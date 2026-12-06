use std::collections::VecDeque;
use std::f32::consts::PI;
use std::fs::File;
use std::io::BufReader;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rodio::{Decoder, OutputStream, Sink, Source};
use rustfft::{num_complex::Complex, FftPlanner};
use tauri::{AppHandle, Emitter};

use crate::models::{EqSettings, PlaybackState, SpectrumData};

const FFT_SIZE: usize = 512;
const BAND_COUNT: usize = 32;
const RING_CAP: usize = 2048;

pub const EQ_FREQS: [f32; 10] = [
    32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Clone, Copy)]
struct BiquadCoeffs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl BiquadCoeffs {
    fn passthrough() -> Self {
        Self {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
        }
    }

    /// Standard RBJ Audio EQ Cookbook peaking EQ filter in f64 for clean low-frequency precision
    fn peaking(freq_hz: f64, sample_rate: f64, gain_db: f64, q: f64) -> Self {
        if gain_db.abs() < 0.05 || freq_hz >= sample_rate * 0.45 {
            return Self::passthrough();
        }
        let a = 10.0f64.powf(gain_db / 40.0);
        let w0 = 2.0 * std::f64::consts::PI * freq_hz / sample_rate;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / (2.0 * q);

        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha / a;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct BiquadState {
    z1: f64,
    z2: f64,
}

impl BiquadState {
    #[inline]
    fn process(&mut self, x: f64, c: &BiquadCoeffs) -> f64 {
        let y = c.b0 * x + self.z1;
        self.z1 = c.b1 * x - c.a1 * y + self.z2;
        self.z2 = c.b2 * x - c.a2 * y;
        y
    }
}

/// C1-continuous soft limiter with smooth knee at 0.92 (no step discontinuity)
#[inline]
fn soft_limit(x: f64) -> f32 {
    const KNEE: f64 = 0.92;
    const CEIL_MARGIN: f64 = 0.075; // asymptotically approaches 0.995
    let ax = x.abs();
    if ax <= KNEE {
        return x as f32;
    }
    let excess = ax - KNEE;
    let limited = KNEE + CEIL_MARGIN * (excess / CEIL_MARGIN).tanh();
    (x.signum() * limited) as f32
}

/// Compute automatic preamp attenuation so boosted EQ bands don't clip 0 dBFS mastered tracks
fn compute_auto_preamp(gains_db: &[f32; 10]) -> f64 {
    let mut max_boost = 0.0f64;
    for i in 0..10 {
        let g = gains_db[i].max(0.0) as f64;
        // Account for gentle overlap from adjacent octave bands
        let left = if i > 0 { gains_db[i - 1].max(0.0) as f64 } else { 0.0 };
        let right = if i < 9 { gains_db[i + 1].max(0.0) as f64 } else { 0.0 };
        let effective = g + 0.25 * (left + right);
        if effective > max_boost {
            max_boost = effective;
        }
    }
    if max_boost <= 0.1 {
        1.0
    } else {
        // Reserve clean digital headroom (capped at -14 dB so volume stays comfortable)
        let atten_db = (max_boost * 0.85).min(14.0);
        10.0f64.powf(-atten_db / 20.0)
    }
}

struct SharedEq {
    settings: EqSettings,
    version: u64,
}

pub enum AudioCommand {
    Play {
        track_id: String,
        path: String,
        duration_secs: f64,
    },
    Pause,
    Resume,
    Stop,
    Seek(f64),
    SetVolume(f32),
}

struct SpectrumTapSource<S>
where
    S: Source<Item = f32>,
{
    inner: S,
    channels: u16,
    sample_rate: f32,
    channel_idx: u16,
    mono_acc: f32,
    ring: Arc<Mutex<VecDeque<f32>>>,
    local_batch: Vec<f32>,
    shared_eq: Arc<Mutex<SharedEq>>,
    eq_version: u64,
    eq_enabled: bool,
    eq_preamp: f64,
    eq_coeffs: [BiquadCoeffs; 10],
    eq_states: Vec<[BiquadState; 10]>,
    sample_counter: u32,
}

impl<S> SpectrumTapSource<S>
where
    S: Source<Item = f32>,
{
    fn new(
        inner: S,
        ring: Arc<Mutex<VecDeque<f32>>>,
        shared_eq: Arc<Mutex<SharedEq>>,
    ) -> Self {
        let channels = inner.channels().max(1);
        let sample_rate = inner.sample_rate().max(8000) as f32;
        let mut src = Self {
            inner,
            channels,
            sample_rate,
            channel_idx: 0,
            mono_acc: 0.0,
            ring,
            local_batch: Vec::with_capacity(128),
            shared_eq,
            eq_version: u64::MAX,
            eq_enabled: false,
            eq_preamp: 1.0,
            eq_coeffs: [BiquadCoeffs::passthrough(); 10],
            eq_states: vec![[BiquadState::default(); 10]; channels as usize],
            sample_counter: 0,
        };
        src.sync_eq();
        src
    }

    fn sync_eq(&mut self) {
        if let Ok(eq) = self.shared_eq.try_lock() {
            if eq.version != self.eq_version {
                self.eq_version = eq.version;
                self.eq_enabled = eq.settings.enabled;
                self.eq_preamp = compute_auto_preamp(&eq.settings.gains_db);
                for i in 0..10 {
                    let gain = eq.settings.gains_db[i].clamp(-12.0, 12.0) as f64;
                    self.eq_coeffs[i] = BiquadCoeffs::peaking(
                        EQ_FREQS[i] as f64,
                        self.sample_rate as f64,
                        gain,
                        1.414,
                    );
                }
            }
        }
    }

    fn flush_batch(&mut self) {
        if self.local_batch.is_empty() {
            return;
        }
        if let Ok(mut buf) = self.ring.try_lock() {
            for &sample in &self.local_batch {
                if buf.len() >= RING_CAP {
                    buf.pop_front();
                }
                buf.push_back(sample);
            }
            self.local_batch.clear();
        } else if self.local_batch.len() > 512 {
            self.local_batch.clear();
        }
    }
}

impl<S> Iterator for SpectrumTapSource<S>
where
    S: Source<Item = f32>,
{
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        let mut sample = self.inner.next()?;
        let ch = self.channel_idx as usize;

        self.sample_counter = self.sample_counter.wrapping_add(1);
        if self.sample_counter & 255 == 0 {
            self.sync_eq();
        }

        if self.eq_enabled && ch < self.eq_states.len() {
            let mut s64 = (sample as f64) * self.eq_preamp;
            let states = &mut self.eq_states[ch];
            for i in 0..10 {
                s64 = states[i].process(s64, &self.eq_coeffs[i]);
            }
            sample = soft_limit(s64);
        }

        self.mono_acc += sample;
        self.channel_idx += 1;
        if self.channel_idx >= self.channels {
            let mono = self.mono_acc / (self.channels as f32);
            self.mono_acc = 0.0;
            self.channel_idx = 0;
            self.local_batch.push(mono);
            if self.local_batch.len() >= 128 {
                self.flush_batch();
            }
        }
        Some(sample)
    }
}

impl<S> Source for SpectrumTapSource<S>
where
    S: Source<Item = f32>,
{
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.inner.channels()
    }

    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }

    fn try_seek(&mut self, pos: Duration) -> Result<(), rodio::source::SeekError> {
        self.channel_idx = 0;
        self.mono_acc = 0.0;
        self.local_batch.clear();
        for ch in &mut self.eq_states {
            *ch = [BiquadState::default(); 10];
        }
        self.inner.try_seek(pos)
    }
}

pub struct AudioEngine {
    tx: Sender<AudioCommand>,
    state: Arc<Mutex<PlaybackState>>,
    spectrum: Arc<Mutex<SpectrumData>>,
    eq: Arc<Mutex<SharedEq>>,
}

impl AudioEngine {
    pub fn new(app_handle: Option<AppHandle>) -> Self {
        let (tx, rx) = mpsc::channel::<AudioCommand>();
        let state = Arc::new(Mutex::new(PlaybackState::default()));
        let spectrum = Arc::new(Mutex::new(SpectrumData::default()));
        let eq = Arc::new(Mutex::new(SharedEq {
            settings: EqSettings::default(),
            version: 0,
        }));
        let worker_state = Arc::clone(&state);
        let worker_spectrum = Arc::clone(&spectrum);
        let worker_eq = Arc::clone(&eq);

        thread::spawn(move || {
            run_audio_thread(rx, worker_state, worker_spectrum, worker_eq, app_handle);
        });

        Self {
            tx,
            state,
            spectrum,
            eq,
        }
    }

    pub fn send(&self, cmd: AudioCommand) -> Result<(), String> {
        self.tx
            .send(cmd)
            .map_err(|e| format!("Audio engine channel closed: {e}"))
    }

    pub fn get_state(&self) -> PlaybackState {
        self.state.lock().map(|s| s.clone()).unwrap_or_default()
    }

    pub fn get_spectrum(&self) -> SpectrumData {
        self.spectrum.lock().map(|s| s.clone()).unwrap_or_default()
    }

    pub fn get_eq(&self) -> EqSettings {
        self.eq
            .lock()
            .map(|e| e.settings.clone())
            .unwrap_or_default()
    }

    pub fn set_eq(&self, mut settings: EqSettings) -> EqSettings {
        for g in &mut settings.gains_db {
            *g = g.clamp(-12.0, 12.0);
        }
        if let Ok(mut eq) = self.eq.lock() {
            eq.settings = settings.clone();
            eq.version = eq.version.wrapping_add(1);
        }
        settings
    }
}

fn compute_fft_bands(
    samples: &[f32],
    fft: &Arc<dyn rustfft::Fft<f32>>,
    window: &[f32],
) -> Vec<f32> {
    let mut buffer: Vec<Complex<f32>> = (0..FFT_SIZE)
        .map(|i| {
            let s = samples.get(i).copied().unwrap_or(0.0);
            Complex::new(s * window[i], 0.0)
        })
        .collect();

    fft.process(&mut buffer);

    let half = FFT_SIZE / 2;
    let mut bands = vec![0.0f32; BAND_COUNT];

    let min_bin = 1.0f32;
    let max_bin = (half - 1) as f32;
    for b in 0..BAND_COUNT {
        let t0 = b as f32 / BAND_COUNT as f32;
        let t1 = (b + 1) as f32 / BAND_COUNT as f32;
        let start = (min_bin * (max_bin / min_bin).powf(t0)).floor() as usize;
        let end = ((min_bin * (max_bin / min_bin).powf(t1)).ceil() as usize)
            .max(start + 1)
            .min(half);

        let mut sum = 0.0f32;
        let count = (end - start).max(1);
        for bin in start..end {
            let mag = buffer[bin].norm() / (FFT_SIZE as f32 * 0.25);
            sum += mag;
        }
        let avg = sum / (count as f32);
        let boost = 1.0 + (b as f32 / BAND_COUNT as f32) * 0.85;
        let scaled = (1.0 + avg * 18.0 * boost).ln() / (1.0 + 18.0f32).ln();
        bands[b] = scaled.clamp(0.0, 1.0);
    }

    bands
}

fn run_audio_thread(
    rx: Receiver<AudioCommand>,
    state: Arc<Mutex<PlaybackState>>,
    spectrum: Arc<Mutex<SpectrumData>>,
    shared_eq: Arc<Mutex<SharedEq>>,
    app_handle: Option<AppHandle>,
) {
    let stream_res = OutputStream::try_default();
    let (_stream, stream_handle) = match stream_res {
        Ok(pair) => pair,
        Err(err) => {
            if let Ok(mut s) = state.lock() {
                s.error = Some(format!("No audio output device available: {err}"));
            }
            return;
        }
    };

    let sample_ring: Arc<Mutex<VecDeque<f32>>> =
        Arc::new(Mutex::new(VecDeque::with_capacity(RING_CAP)));
    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FFT_SIZE);
    let hann_window: Vec<f32> = (0..FFT_SIZE)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
        .collect();
    let mut smoothed_bands = vec![0.0f32; BAND_COUNT];
    let mut smoothed_bass = 0.0f32;

    let mut sink: Option<Sink> = None;
    let mut current_volume: f32 = 0.85;
    let mut active_track = false;

    loop {
        let mut pending_seek: Option<f64> = None;

        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                AudioCommand::Play {
                    track_id,
                    path,
                    duration_secs,
                } => {
                    pending_seek = None;
                    if let Some(old_sink) = sink.take() {
                        old_sink.stop();
                    }
                    if let Ok(mut buf) = sample_ring.lock() {
                        buf.clear();
                    }
                    active_track = false;

                    match File::open(&path) {
                        Ok(file) => {
                            let reader = BufReader::new(file);
                            match Decoder::new(reader) {
                                Ok(source) => match Sink::try_new(&stream_handle) {
                                    Ok(new_sink) => {
                                        let tapped = SpectrumTapSource::new(
                                            source.convert_samples::<f32>(),
                                            Arc::clone(&sample_ring),
                                            Arc::clone(&shared_eq),
                                        );
                                        new_sink.set_volume(current_volume);
                                        new_sink.append(tapped);
                                        new_sink.play();
                                        sink = Some(new_sink);
                                        active_track = true;

                                        if let Ok(mut s) = state.lock() {
                                            s.current_track_id = Some(track_id);
                                            s.is_playing = true;
                                            s.is_paused = false;
                                            s.position_secs = 0.0;
                                            s.duration_secs = duration_secs;
                                            s.volume = current_volume;
                                            s.ended = false;
                                            s.error = None;
                                        }
                                    }
                                    Err(err) => {
                                        if let Ok(mut s) = state.lock() {
                                            s.error =
                                                Some(format!("Failed to create audio sink: {err}"));
                                            s.is_playing = false;
                                        }
                                    }
                                },
                                Err(err) => {
                                    if let Ok(mut s) = state.lock() {
                                        s.error =
                                            Some(format!("Failed to decode audio file: {err}"));
                                        s.is_playing = false;
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            if let Ok(mut s) = state.lock() {
                                s.error = Some(format!("Failed to open file: {err}"));
                                s.is_playing = false;
                            }
                        }
                    }
                }
                AudioCommand::Pause => {
                    if let Some(ref s_ref) = sink {
                        s_ref.pause();
                        if let Ok(mut s) = state.lock() {
                            s.is_playing = false;
                            s.is_paused = true;
                        }
                    }
                }
                AudioCommand::Resume => {
                    if let Some(ref s_ref) = sink {
                        s_ref.play();
                        if let Ok(mut s) = state.lock() {
                            s.is_playing = true;
                            s.is_paused = false;
                            s.ended = false;
                        }
                    }
                }
                AudioCommand::Stop => {
                    pending_seek = None;
                    if let Some(old_sink) = sink.take() {
                        old_sink.stop();
                    }
                    if let Ok(mut buf) = sample_ring.lock() {
                        buf.clear();
                    }
                    active_track = false;
                    if let Ok(mut s) = state.lock() {
                        s.is_playing = false;
                        s.is_paused = false;
                        s.position_secs = 0.0;
                        s.ended = false;
                    }
                }
                AudioCommand::Seek(target_secs) => {
                    // Coalesce rapid seeks — only apply the latest target after draining the queue
                    pending_seek = Some(target_secs);
                }
                AudioCommand::SetVolume(vol) => {
                    current_volume = vol.clamp(0.0, 1.0);
                    if let Some(ref s_ref) = sink {
                        s_ref.set_volume(current_volume);
                    }
                    if let Ok(mut s) = state.lock() {
                        s.volume = current_volume;
                    }
                }
            }
        }

        if let Some(target_secs) = pending_seek {
            if let Some(ref s_ref) = sink {
                let max_seek = state
                    .lock()
                    .ok()
                    .map(|s| {
                        if s.duration_secs > 1.0 {
                            s.duration_secs - 0.5
                        } else {
                            s.duration_secs.max(0.0)
                        }
                    })
                    .unwrap_or(target_secs);
                let clamped = target_secs.clamp(0.0, max_seek.max(0.0));
                if let Ok(mut buf) = sample_ring.lock() {
                    buf.clear();
                }
                if s_ref.try_seek(Duration::from_secs_f64(clamped)).is_ok() {
                    if let Ok(mut s) = state.lock() {
                        s.position_secs = clamped;
                        s.ended = false;
                    }
                }
            }
        }

        let mut playing_now = false;
        if let Some(ref s_ref) = sink {
            if active_track && s_ref.empty() {
                active_track = false;
                if let Ok(mut s) = state.lock() {
                    s.is_playing = false;
                    s.is_paused = false;
                    s.position_secs = s.duration_secs;
                    s.ended = true;
                }
            } else if active_track && !s_ref.is_paused() {
                playing_now = true;
                let pos = s_ref.get_pos().as_secs_f64();
                if let Ok(mut s) = state.lock() {
                    s.position_secs = if s.duration_secs > 0.0 {
                        pos.min(s.duration_secs)
                    } else {
                        pos
                    };
                }
            }
        }

        if playing_now {
            let window_samples: Vec<f32> = if let Ok(buf) = sample_ring.lock() {
                if buf.len() >= FFT_SIZE {
                    let skip = buf.len() - FFT_SIZE;
                    buf.iter().skip(skip).copied().collect()
                } else {
                    buf.iter().copied().collect()
                }
            } else {
                Vec::new()
            };

            if window_samples.len() >= 64 {
                let raw = compute_fft_bands(&window_samples, &fft, &hann_window);
                for i in 0..BAND_COUNT {
                    let target = raw[i];
                    if target > smoothed_bands[i] {
                        smoothed_bands[i] = smoothed_bands[i] * 0.45 + target * 0.55;
                    } else {
                        smoothed_bands[i] = smoothed_bands[i] * 0.78 + target * 0.22;
                    }
                }
                let raw_bass =
                    (smoothed_bands[0] + smoothed_bands[1] + smoothed_bands[2] + smoothed_bands[3])
                        / 4.0;
                smoothed_bass = smoothed_bass * 0.6 + raw_bass * 0.4;
            }
        } else {
            for b in &mut smoothed_bands {
                *b *= 0.82;
                if *b < 0.005 {
                    *b = 0.0;
                }
            }
            smoothed_bass *= 0.82;
            if smoothed_bass < 0.005 {
                smoothed_bass = 0.0;
            }
        }

        let frame = SpectrumData {
            bands: smoothed_bands.clone(),
            bass: smoothed_bass,
            is_playing: playing_now,
        };

        if let Ok(mut sp) = spectrum.lock() {
            *sp = frame.clone();
        }
        if let Some(ref handle) = app_handle {
            let _ = handle.emit("spectrum-frame", &frame);
        }

        thread::sleep(Duration::from_millis(33));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fft_detects_sine_wave_energy() {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);
        let window: Vec<f32> = (0..FFT_SIZE)
            .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
            .collect();

        let samples: Vec<f32> = (0..FFT_SIZE)
            .map(|i| (2.0 * PI * 440.0 * (i as f32) / 44100.0).sin())
            .collect();
        let bands = compute_fft_bands(&samples, &fft, &window);
        assert_eq!(bands.len(), BAND_COUNT);
        let max_val = bands.iter().copied().fold(0.0f32, f32::max);
        assert!(max_val > 0.2, "Expected noticeable FFT energy, got {max_val}");
    }

    #[test]
    fn biquad_eq_boosts_target_frequency() {
        let coeffs = BiquadCoeffs::peaking(1000.0, 44100.0, 6.0, 1.414);
        let mut st = BiquadState::default();
        let mut max_out = 0.0f64;
        for i in 0..1024 {
            let x = 0.25 * (2.0 * std::f64::consts::PI * 1000.0 * (i as f64) / 44100.0).sin();
            let y = st.process(x, &coeffs);
            assert!(y.is_finite());
            if i > 256 {
                max_out = max_out.max(y.abs());
            }
        }
        // +6 dB should roughly double amplitude (~0.5)
        assert!(max_out > 0.42, "Expected boosted peak > 0.42, got {max_out}");
    }

    #[test]
    fn soft_limiter_is_smooth_and_bounded() {
        let below = soft_limit(0.919);
        let at = soft_limit(0.920);
        let above = soft_limit(0.921);
        assert!((at - below).abs() < 0.002);
        assert!((above - at).abs() < 0.002);
        assert!(above > at && at > below);
        assert!(soft_limit(5.0) < 1.0);
        assert!(soft_limit(-5.0) > -1.0);
    }

    #[test]
    fn auto_preamp_attenuates_bass_boost() {
        let flat = compute_auto_preamp(&[0.0; 10]);
        assert!((flat - 1.0).abs() < 1e-6);
        let bass = compute_auto_preamp(&[7.0, 6.0, 4.5, 2.0, 0.0, 0.0, 0.0, 1.0, 1.5, 1.0]);
        assert!(bass < 0.55 && bass > 0.25, "Expected clean headroom preamp, got {bass}");
    }
}
