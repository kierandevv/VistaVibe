use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::models::{LibraryData, LyricLine, LyricsData, Playlist, Track};

const SUPPORTED_EXTENSIONS: &[&str] = &["mp3", "flac", "wav", "ogg", "m4a", "aac", "opus"];

pub fn is_supported_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| SUPPORTED_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn extract_track_metadata(path: &Path) -> Option<Track> {
    if !path.is_file() || !is_supported_audio(path) {
        return None;
    }

    let path_str = path.to_string_lossy().to_string();
    let file_stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown Track")
        .to_string();
    let format = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("AUDIO")
        .to_ascii_uppercase();

    let mut title = file_stem;
    let mut artist = "Unknown Artist".to_string();
    let mut album = "Unknown Album".to_string();
    let mut track_number: Option<u32> = None;
    let mut year: Option<u32> = None;
    let mut duration_secs: f64 = 0.0;
    let mut has_artwork = false;

    if let Ok(tagged_file) = Probe::open(path).and_then(|p| p.read()) {
        duration_secs = tagged_file.properties().duration().as_secs_f64();

        if let Some(tag) = tagged_file
            .primary_tag()
            .or_else(|| tagged_file.first_tag())
        {
            if let Some(t) = tag.title() {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    title = trimmed.to_string();
                }
            }
            if let Some(a) = tag.artist() {
                let trimmed = a.trim();
                if !trimmed.is_empty() {
                    artist = trimmed.to_string();
                }
            }
            if let Some(al) = tag.album() {
                let trimmed = al.trim();
                if !trimmed.is_empty() {
                    album = trimmed.to_string();
                }
            }
            track_number = tag.track();
            year = tag.year();
            has_artwork = !tag.pictures().is_empty();
        }
    }

    Some(Track {
        id: Uuid::new_v4().to_string(),
        path: path_str,
        title,
        artist,
        album,
        track_number,
        year,
        duration_secs,
        format,
        has_artwork,
        added_at: now_unix_secs(),
        favorite: false,
        play_count: 0,
        last_played_at: None,
    })
}

pub fn parse_lrc(content: &str) -> LyricsData {
    let mut lines: Vec<LyricLine> = Vec::new();
    let mut has_timestamps = false;

    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Parse one or more leading [mm:ss.xx] tags
        let mut rest = trimmed;
        let mut timestamps: Vec<f64> = Vec::new();
        while rest.starts_with('[') {
            if let Some(end_idx) = rest.find(']') {
                let tag = &rest[1..end_idx];
                if let Some((m_str, s_str)) = tag.split_once(':') {
                    if let (Ok(mins), Ok(secs)) = (m_str.parse::<f64>(), s_str.parse::<f64>()) {
                        timestamps.push(mins * 60.0 + secs);
                        has_timestamps = true;
                        rest = &rest[end_idx + 1..];
                        continue;
                    }
                }
            }
            break;
        }

        let text = rest.trim().to_string();
        if !timestamps.is_empty() {
            for ts in timestamps {
                lines.push(LyricLine {
                    time_secs: Some(ts),
                    text: text.clone(),
                });
            }
        } else if !trimmed.starts_with('[') {
            lines.push(LyricLine {
                time_secs: None,
                text: trimmed.to_string(),
            });
        }
    }

    if has_timestamps {
        lines.sort_by(|a, b| {
            a.time_secs
                .unwrap_or(f64::MAX)
                .partial_cmp(&b.time_secs.unwrap_or(f64::MAX))
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    }

    LyricsData {
        synced: has_timestamps,
        source: "lrc".to_string(),
        lines,
    }
}

pub fn read_track_lyrics(path: &Path) -> Option<LyricsData> {
    // 1. Look for sidecar .lrc file
    let lrc_path = path.with_extension("lrc");
    if lrc_path.is_file() {
        if let Ok(content) = fs::read_to_string(&lrc_path) {
            let parsed = parse_lrc(&content);
            if !parsed.lines.is_empty() {
                return Some(parsed);
            }
        }
    }

    // 2. Fallback to embedded lyrics tag via lofty
    let tagged_file = Probe::open(path).ok()?.read().ok()?;
    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag())?;
    let raw_lyrics = tag.get_string(&ItemKey::Lyrics)?;
    let trimmed = raw_lyrics.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut parsed = parse_lrc(trimmed);
    parsed.source = "embedded".to_string();
    if parsed.lines.is_empty() {
        return None;
    }
    Some(parsed)
}

pub fn save_track_lyrics(path: &Path, content: &str) -> Result<LyricsData, String> {
    let lrc_path = path.with_extension("lrc");
    fs::write(&lrc_path, content).map_err(|e| format!("Failed to save .lrc file: {e}"))?;
    Ok(parse_lrc(content))
}

pub fn read_track_artwork_data_url(path: &Path) -> Option<String> {
    let tagged_file = Probe::open(path).ok()?.read().ok()?;
    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag())?;
    let pic = tag.pictures().first()?;
    let data = pic.data();
    // Avoid sending excessively huge uncompressed images
    if data.is_empty() || data.len() > 4 * 1024 * 1024 {
        return None;
    }
    let mime = pic
        .mime_type()
        .map(|m| m.as_str())
        .unwrap_or("image/jpeg");
    let encoded = BASE64.encode(data);
    Some(format!("data:{mime};base64,{encoded}"))
}

pub struct LibraryStore {
    storage_path: PathBuf,
    pub data: LibraryData,
    pub artwork_cache: HashMap<String, Option<String>>,
}

impl LibraryStore {
    pub fn load(storage_path: PathBuf) -> Self {
        let data = fs::read_to_string(&storage_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<LibraryData>(&raw).ok())
            .unwrap_or_default();

        Self {
            storage_path,
            data,
            artwork_cache: HashMap::new(),
        }
    }

    pub fn save(&self) -> Result<(), String> {
        if let Some(parent) = self.storage_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create app data directory: {e}"))?;
        }
        let json = serde_json::to_string_pretty(&self.data)
            .map_err(|e| format!("Failed to serialize library: {e}"))?;
        fs::write(&self.storage_path, json)
            .map_err(|e| format!("Failed to save library file: {e}"))
    }

    pub fn scan_folder(&mut self, folder: &str) -> Result<usize, String> {
        let folder_path = PathBuf::from(folder);
        if !folder_path.is_dir() {
            return Err(format!("Folder does not exist: {folder}"));
        }

        let normalized = folder_path.to_string_lossy().to_string();
        if !self.data.folders.contains(&normalized) {
            self.data.folders.push(normalized);
        }

        let existing_paths: HashSet<String> = self
            .data
            .tracks
            .iter()
            .map(|t| t.path.to_ascii_lowercase())
            .collect();

        let mut added = 0usize;
        for entry in WalkDir::new(&folder_path)
            .follow_links(true)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let path = entry.path();
            if path.is_file() && is_supported_audio(path) {
                let key = path.to_string_lossy().to_ascii_lowercase();
                if !existing_paths.contains(&key) {
                    if let Some(track) = extract_track_metadata(path) {
                        self.data.tracks.push(track);
                        added += 1;
                    }
                }
            }
        }

        self.save()?;
        Ok(added)
    }

    pub fn add_files(&mut self, paths: &[String]) -> Result<usize, String> {
        let mut existing_paths: HashSet<String> = self
            .data
            .tracks
            .iter()
            .map(|t| t.path.to_ascii_lowercase())
            .collect();

        let mut added = 0usize;
        for raw in paths {
            let path = Path::new(raw);
            if path.is_dir() {
                added += self.scan_folder(raw)?;
                existing_paths = self
                    .data
                    .tracks
                    .iter()
                    .map(|t| t.path.to_ascii_lowercase())
                    .collect();
            } else if path.is_file() && is_supported_audio(path) {
                let key = path.to_string_lossy().to_ascii_lowercase();
                if !existing_paths.contains(&key) {
                    if let Some(track) = extract_track_metadata(path) {
                        existing_paths.insert(key);
                        self.data.tracks.push(track);
                        added += 1;
                    }
                }
            }
        }

        self.save()?;
        Ok(added)
    }

    pub fn rescan_all(&mut self) -> Result<usize, String> {
        // Prune tracks whose files no longer exist on disk
        self.data.tracks.retain(|t| Path::new(&t.path).is_file());
        let valid_ids: HashSet<String> = self.data.tracks.iter().map(|t| t.id.clone()).collect();
        for playlist in &mut self.data.playlists {
            playlist.track_ids.retain(|id| valid_ids.contains(id));
        }

        let folders = self.data.folders.clone();
        let mut total_added = 0usize;
        for folder in folders {
            if Path::new(&folder).is_dir() {
                total_added += self.scan_folder(&folder)?;
            }
        }
        self.save()?;
        Ok(total_added)
    }

    pub fn remove_folder(&mut self, folder: &str) -> Result<(), String> {
        let lower_folder = folder.to_ascii_lowercase();
        self.data
            .folders
            .retain(|f| f.to_ascii_lowercase() != lower_folder);
        self.data
            .tracks
            .retain(|t| !t.path.to_ascii_lowercase().starts_with(&lower_folder));

        let valid_ids: HashSet<String> = self.data.tracks.iter().map(|t| t.id.clone()).collect();
        for playlist in &mut self.data.playlists {
            playlist.track_ids.retain(|id| valid_ids.contains(id));
        }
        self.save()
    }

    pub fn create_playlist(&mut self, name: String) -> Result<Playlist, String> {
        let trimmed = name.trim().to_string();
        if trimmed.is_empty() {
            return Err("Playlist name cannot be empty".to_string());
        }
        let playlist = Playlist {
            id: Uuid::new_v4().to_string(),
            name: trimmed,
            track_ids: Vec::new(),
            created_at: now_unix_secs(),
        };
        self.data.playlists.push(playlist.clone());
        self.save()?;
        Ok(playlist)
    }

    pub fn delete_playlist(&mut self, playlist_id: &str) -> Result<(), String> {
        self.data.playlists.retain(|p| p.id != playlist_id);
        self.save()
    }

    pub fn add_track_to_playlist(
        &mut self,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        let playlist = self
            .data
            .playlists
            .iter_mut()
            .find(|p| p.id == playlist_id)
            .ok_or_else(|| "Playlist not found".to_string())?;

        if !playlist.track_ids.iter().any(|id| id == track_id) {
            playlist.track_ids.push(track_id.to_string());
            self.save()?;
        }
        Ok(())
    }

    pub fn remove_track_from_playlist(
        &mut self,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        let playlist = self
            .data
            .playlists
            .iter_mut()
            .find(|p| p.id == playlist_id)
            .ok_or_else(|| "Playlist not found".to_string())?;

        playlist.track_ids.retain(|id| id != track_id);
        self.save()
    }

    pub fn reorder_playlist_tracks(
        &mut self,
        playlist_id: &str,
        from_index: usize,
        to_index: usize,
    ) -> Result<(), String> {
        let playlist = self
            .data
            .playlists
            .iter_mut()
            .find(|p| p.id == playlist_id)
            .ok_or_else(|| "Playlist not found".to_string())?;

        let len = playlist.track_ids.len();
        if from_index >= len || to_index >= len {
            return Err("Reorder index out of bounds".to_string());
        }
        if from_index == to_index {
            return Ok(());
        }
        let item = playlist.track_ids.remove(from_index);
        playlist.track_ids.insert(to_index, item);
        self.save()
    }

    pub fn export_playlist_m3u(&self, playlist_id: &str, target_path: &str) -> Result<(), String> {
        let playlist = self
            .data
            .playlists
            .iter()
            .find(|p| p.id == playlist_id)
            .ok_or_else(|| "Playlist not found".to_string())?;

        let track_map: HashMap<&str, &Track> = self
            .data
            .tracks
            .iter()
            .map(|t| (t.id.as_str(), t))
            .collect();

        let mut lines = vec!["#EXTM3U".to_string()];
        for id in &playlist.track_ids {
            if let Some(track) = track_map.get(id.as_str()) {
                let secs = track.duration_secs.round() as i64;
                lines.push(format!("#EXTINF:{},{} - {}", secs, track.artist, track.title));
                lines.push(track.path.clone());
            }
        }

        fs::write(target_path, lines.join("\n"))
            .map_err(|e| format!("Failed to export M3U playlist: {e}"))
    }

    pub fn import_playlist_m3u(&mut self, m3u_path: &str) -> Result<Playlist, String> {
        let path = Path::new(m3u_path);
        let content = fs::read_to_string(path)
            .map_err(|e| format!("Failed to read M3U file: {e}"))?;
        let base_dir = path.parent().unwrap_or_else(|| Path::new(""));
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Imported Playlist")
            .to_string();

        let mut resolved_paths: Vec<String> = Vec::new();
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let entry_path = PathBuf::from(trimmed);
            let full_path = if entry_path.is_absolute() {
                entry_path
            } else {
                base_dir.join(entry_path)
            };
            if full_path.is_file() && is_supported_audio(&full_path) {
                resolved_paths.push(full_path.to_string_lossy().to_string());
            }
        }

        self.add_files(&resolved_paths)?;

        let path_to_id: HashMap<String, String> = self
            .data
            .tracks
            .iter()
            .map(|t| (t.path.to_ascii_lowercase(), t.id.clone()))
            .collect();

        let mut track_ids = Vec::new();
        for p in resolved_paths {
            if let Some(id) = path_to_id.get(&p.to_ascii_lowercase()) {
                if !track_ids.contains(id) {
                    track_ids.push(id.clone());
                }
            }
        }

        let playlist = Playlist {
            id: Uuid::new_v4().to_string(),
            name,
            track_ids,
            created_at: now_unix_secs(),
        };
        self.data.playlists.push(playlist.clone());
        self.save()?;
        Ok(playlist)
    }

    pub fn get_artwork(&mut self, path: &str) -> Option<String> {
        if let Some(cached) = self.artwork_cache.get(path) {
            return cached.clone();
        }
        let art = read_track_artwork_data_url(Path::new(path));
        self.artwork_cache.insert(path.to_string(), art.clone());
        art
    }

    pub fn toggle_favorite(&mut self, track_id: &str) -> Result<bool, String> {
        let track = self
            .data
            .tracks
            .iter_mut()
            .find(|t| t.id == track_id)
            .ok_or_else(|| "Track not found".to_string())?;
        track.favorite = !track.favorite;
        let state = track.favorite;
        self.save()?;
        Ok(state)
    }

    pub fn record_play(&mut self, track_id: &str) -> Result<(), String> {
        if let Some(track) = self.data.tracks.iter_mut().find(|t| t.id == track_id) {
            track.play_count = track.play_count.saturating_add(1);
            track.last_played_at = Some(now_unix_secs());
            let _ = self.save();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn supported_extensions_work() {
        assert!(is_supported_audio(Path::new("song.mp3")));
        assert!(is_supported_audio(Path::new("song.FLAC")));
        assert!(is_supported_audio(Path::new("song.m4a")));
        assert!(is_supported_audio(Path::new("song.ogg")));
        assert!(is_supported_audio(Path::new("song.wav")));
        assert!(!is_supported_audio(Path::new("cover.png")));
        assert!(!is_supported_audio(Path::new("notes.txt")));
    }

    #[test]
    fn playlist_crud_works() {
        let tmp = std::env::temp_dir().join(format!("vistavibe_test_{}.json", Uuid::new_v4()));
        let mut store = LibraryStore::load(tmp.clone());

        let pl = store.create_playlist("Aero Mix".to_string()).unwrap();
        assert_eq!(store.data.playlists.len(), 1);

        store.add_track_to_playlist(&pl.id, "track-1").unwrap();
        store.add_track_to_playlist(&pl.id, "track-1").unwrap(); // dedup
        assert_eq!(store.data.playlists[0].track_ids, vec!["track-1"]);

        store.remove_track_from_playlist(&pl.id, "track-1").unwrap();
        assert!(store.data.playlists[0].track_ids.is_empty());

        store.delete_playlist(&pl.id).unwrap();
        assert!(store.data.playlists.is_empty());

        let _ = fs::remove_file(tmp);
    }

    #[test]
    fn parse_lrc_handles_timestamps() {
        let sample = "[ti:Test]\n[00:12.50]Hello Aero world\n[00:25.00]Crystal clear skies\n";
        let parsed = parse_lrc(sample);
        assert!(parsed.synced);
        assert_eq!(parsed.lines.len(), 2);
        assert_eq!(parsed.lines[0].text, "Hello Aero world");
        assert!((parsed.lines[0].time_secs.unwrap() - 12.5).abs() < 0.01);
        assert!((parsed.lines[1].time_secs.unwrap() - 25.0).abs() < 0.01);
    }

    #[test]
    fn playlist_reorder_works() {
        let tmp = std::env::temp_dir().join(format!("vistavibe_reorder_{}.json", Uuid::new_v4()));
        let mut store = LibraryStore::load(tmp.clone());

        let pl = store.create_playlist("Order Test".to_string()).unwrap();
        store.add_track_to_playlist(&pl.id, "a").unwrap();
        store.add_track_to_playlist(&pl.id, "b").unwrap();
        store.add_track_to_playlist(&pl.id, "c").unwrap();

        store.reorder_playlist_tracks(&pl.id, 0, 2).unwrap();
        assert_eq!(store.data.playlists[0].track_ids, vec!["b", "c", "a"]);

        store.reorder_playlist_tracks(&pl.id, 2, 1).unwrap();
        assert_eq!(store.data.playlists[0].track_ids, vec!["b", "a", "c"]);

        let _ = fs::remove_file(tmp);
    }
}
