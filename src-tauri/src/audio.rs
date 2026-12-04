use std::fs::File;
use std::io::BufReader;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rodio::{Decoder, OutputStream, Sink};

use crate::models::PlaybackState;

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

pub struct AudioEngine {
    tx: Sender<AudioCommand>,
    state: Arc<Mutex<PlaybackState>>,
}

impl AudioEngine {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<AudioCommand>();
        let state = Arc::new(Mutex::new(PlaybackState::default()));
        let worker_state = Arc::clone(&state);

        thread::spawn(move || {
            run_audio_thread(rx, worker_state);
        });

        Self { tx, state }
    }

    pub fn send(&self, cmd: AudioCommand) -> Result<(), String> {
        self.tx
            .send(cmd)
            .map_err(|e| format!("Audio engine channel closed: {e}"))
    }

    pub fn get_state(&self) -> PlaybackState {
        self.state
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default()
    }
}

fn run_audio_thread(rx: Receiver<AudioCommand>, state: Arc<Mutex<PlaybackState>>) {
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
                    active_track = false;

                    match File::open(&path) {
                        Ok(file) => {
                            let reader = BufReader::new(file);
                            match Decoder::new(reader) {
                                Ok(source) => match Sink::try_new(&stream_handle) {
                                    Ok(new_sink) => {
                                        new_sink.set_volume(current_volume);
                                        new_sink.append(source);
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

        thread::sleep(Duration::from_millis(50));
    }
}
