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

use crate::models::{PlaybackState, SpectrumData};

const FFT_SIZE: usize = 512;
const BAND_COUNT: usize = 32;
const RING_CAP: usize = 2048;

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
    channel_idx: u16,
    mono_acc: f32,
    ring: Arc<Mutex<VecDeque<f32>>>,
    local_batch: Vec<f32>,
}

impl<S> SpectrumTapSource<S>
where
    S: Source<Item = f32>,
{
    fn new(inner: S, ring: Arc<Mutex<VecDeque<f32>>>) -> Self {
        let channels = inner.channels().max(1);
        Self {
            inner,
            channels,
            channel_idx: 0,
            mono_acc: 0.0,
            ring,
            local_batch: Vec::with_capacity(128),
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
        let sample = self.inner.next()?;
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
        self.inner.try_seek(pos)
    }
}

pub struct AudioEngine {
    tx: Sender<AudioCommand>,
    state: Arc<Mutex<PlaybackState>>,
    spectrum: Arc<Mutex<SpectrumData>>,
}

impl AudioEngine {
    pub fn new(app_handle: Option<AppHandle>) -> Self {
        let (tx, rx) = mpsc::channel::<AudioCommand>();
        let state = Arc::new(Mutex::new(PlaybackState::default()));
        let spectrum = Arc::new(Mutex::new(SpectrumData::default()));
        let worker_state = Arc::clone(&state);
        let worker_spectrum = Arc::clone(&spectrum);

        thread::spawn(move || {
            run_audio_thread(rx, worker_state, worker_spectrum, app_handle);
        });

        Self {
            tx,
            state,
            spectrum,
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
}

fn compute_fft_bands(samples: &[f32], fft: &Arc<dyn rustfft::Fft<f32>>, window: &[f32]) -> Vec<f32> {
    let mut buffer: Vec<Complex<f32>> = (0..FFT_SIZE)
        .map(|i| {
            let s = samples.get(i).copied().unwrap_or(0.0);
            Complex::new(s * window[i], 0.0)
        })
        .collect();

    fft.process(&mut buffer);

    let half = FFT_SIZE / 2;
    let mut bands = vec![0.0f32; BAND_COUNT];

    // Logarithmic bin grouping across bins 1..half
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
        // Gentle perceptual compression so quiet details and loud bass both look lush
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

    let sample_ring: Arc<Mutex<VecDeque<f32>>> = Arc::new(Mutex::new(VecDeque::with_capacity(RING_CAP)));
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
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                AudioCommand::Play {
                    track_id,
                    path,
                    duration_secs,
                } => {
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
                                            s.error = Some(format!("Failed to create audio sink: {err}"));
                                            s.is_playing = false;
                                        }
                                    }
                                },
                                Err(err) => {
                                    if let Ok(mut s) = state.lock() {
                                        s.error = Some(format!("Failed to decode audio file: {err}"));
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
                    if let Some(ref s_ref) = sink {
                        let clamped = target_secs.max(0.0);
                        let _ = s_ref.try_seek(Duration::from_secs_f64(clamped));
                        if let Ok(mut s) = state.lock() {
                            s.position_secs = clamped;
                            s.ended = false;
                        }
                    }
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

        // Compute live FFT bands when playing, or decay smoothly when idle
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
                let raw_bass = (smoothed_bands[0] + smoothed_bands[1] + smoothed_bands[2] + smoothed_bands[3]) / 4.0;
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

        // Generate a 440Hz sine wave at 44.1kHz
        let samples: Vec<f32> = (0..FFT_SIZE)
            .map(|i| (2.0 * PI * 440.0 * (i as f32) / 44100.0).sin())
            .collect();
        let bands = compute_fft_bands(&samples, &fft, &window);
        assert_eq!(bands.len(), BAND_COUNT);
        let max_val = bands.iter().copied().fold(0.0f32, f32::max);
        assert!(max_val > 0.2, "Expected noticeable FFT energy, got {max_val}");
    }
}
