mod audio;
mod library;
mod models;

use std::path::Path;
use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, State};

use crate::audio::{AudioCommand, AudioEngine};
use crate::library::{read_track_lyrics, save_track_lyrics as save_lrc_file, LibraryStore};
use crate::models::{EqSettings, LibraryData, LyricsData, PlaybackState, Playlist, SpectrumData};

struct AppState {
    audio: AudioEngine,
    library: Mutex<LibraryStore>,
}

#[tauri::command]
fn get_library(state: State<'_, AppState>) -> Result<LibraryData, String> {
    let lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn scan_folder(folder: String, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.scan_folder(&folder)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn add_files(paths: Vec<String>, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.add_files(&paths)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn rescan_library(state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.rescan_all()?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn remove_folder(folder: String, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.remove_folder(&folder)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn get_track_artwork(path: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    Ok(lib.get_artwork(&path))
}

#[tauri::command]
fn get_track_lyrics(path: String) -> Option<LyricsData> {
    read_track_lyrics(Path::new(&path))
}

#[tauri::command]
fn save_track_lyrics(path: String, content: String) -> Result<LyricsData, String> {
    save_lrc_file(Path::new(&path), &content)
}

#[tauri::command]
fn toggle_favorite(track_id: String, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.toggle_favorite(&track_id)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn create_playlist(name: String, state: State<'_, AppState>) -> Result<Playlist, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.create_playlist(name)
}

#[tauri::command]
fn delete_playlist(playlist_id: String, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.delete_playlist(&playlist_id)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn add_track_to_playlist(
    playlist_id: String,
    track_id: String,
    state: State<'_, AppState>,
) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.add_track_to_playlist(&playlist_id, &track_id)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn remove_track_from_playlist(
    playlist_id: String,
    track_id: String,
    state: State<'_, AppState>,
) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.remove_track_from_playlist(&playlist_id, &track_id)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn reorder_playlist_tracks(
    playlist_id: String,
    from_index: usize,
    to_index: usize,
    state: State<'_, AppState>,
) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.reorder_playlist_tracks(&playlist_id, from_index, to_index)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn export_playlist_m3u(
    playlist_id: String,
    target_path: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.export_playlist_m3u(&playlist_id, &target_path)
}

#[tauri::command]
fn import_playlist_m3u(m3u_path: String, state: State<'_, AppState>) -> Result<LibraryData, String> {
    let mut lib = state
        .library
        .lock()
        .map_err(|_| "Library lock poisoned".to_string())?;
    lib.import_playlist_m3u(&m3u_path)?;
    Ok(lib.data.clone())
}

#[tauri::command]
fn play_track(track_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let (path, duration_secs) = {
        let mut lib = state
            .library
            .lock()
            .map_err(|_| "Library lock poisoned".to_string())?;
        let (path, duration_secs) = {
            let track = lib
                .data
                .tracks
                .iter()
                .find(|t| t.id == track_id)
                .ok_or_else(|| "Track not found in library".to_string())?;
            (track.path.clone(), track.duration_secs)
        };
        let _ = lib.record_play(&track_id);
        (path, duration_secs)
    };

    state.audio.send(AudioCommand::Play {
        track_id,
        path,
        duration_secs,
    })
}

#[tauri::command]
fn pause_playback(state: State<'_, AppState>) -> Result<(), String> {
    state.audio.send(AudioCommand::Pause)
}

#[tauri::command]
fn resume_playback(state: State<'_, AppState>) -> Result<(), String> {
    state.audio.send(AudioCommand::Resume)
}

#[tauri::command]
fn stop_playback(state: State<'_, AppState>) -> Result<(), String> {
    state.audio.send(AudioCommand::Stop)
}

#[tauri::command]
fn seek_playback(position_secs: f64, state: State<'_, AppState>) -> Result<(), String> {
    state.audio.send(AudioCommand::Seek(position_secs))
}

#[tauri::command]
fn set_volume(volume: f32, state: State<'_, AppState>) -> Result<(), String> {
    state.audio.send(AudioCommand::SetVolume(volume))
}

#[tauri::command]
fn get_playback_state(state: State<'_, AppState>) -> PlaybackState {
    state.audio.get_state()
}

#[tauri::command]
fn get_spectrum(state: State<'_, AppState>) -> SpectrumData {
    state.audio.get_spectrum()
}

#[tauri::command]
fn get_eq(state: State<'_, AppState>) -> EqSettings {
    state.audio.get_eq()
}

#[tauri::command]
fn set_eq(settings: EqSettings, state: State<'_, AppState>) -> EqSettings {
    state.audio.set_eq(settings)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default());
            let storage_path = app_data_dir.join("library.json");

            let app_state = AppState {
                audio: AudioEngine::new(Some(app.handle().clone())),
                library: Mutex::new(LibraryStore::load(storage_path)),
            };

            app.manage(app_state);

            // Native Windows System Tray Icon
            let show_item = MenuItem::with_id(app, "show", "Show VistaVibe", true, None::<&str>)?;
            let play_pause_item =
                MenuItem::with_id(app, "play_pause", "Play / Pause", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit VistaVibe", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &play_pause_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("VistaVibe — Frutiger Aero Music Player")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "play_pause" => {
                        let st = app.state::<AppState>();
                        let pb = st.audio.get_state();
                        if pb.is_playing {
                            let _ = st.audio.send(AudioCommand::Pause);
                        } else if pb.is_paused {
                            let _ = st.audio.send(AudioCommand::Resume);
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(win) = tray.app_handle().get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_library,
            scan_folder,
            add_files,
            rescan_library,
            remove_folder,
            get_track_artwork,
            get_track_lyrics,
            save_track_lyrics,
            toggle_favorite,
            create_playlist,
            delete_playlist,
            add_track_to_playlist,
            remove_track_from_playlist,
            reorder_playlist_tracks,
            export_playlist_m3u,
            import_playlist_m3u,
            play_track,
            pause_playback,
            resume_playback,
            stop_playback,
            seek_playback,
            set_volume,
            get_playback_state,
            get_spectrum,
            get_eq,
            set_eq,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VistaVibe");
}
