import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { LibraryData, PlaybackState, Playlist } from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const api = {
  async getLibrary(): Promise<LibraryData> {
    if (!isTauriRuntime()) {
      return { folders: [], tracks: [], playlists: [] };
    }
    return invoke<LibraryData>("get_library");
  },

  async pickAndScanFolder(): Promise<LibraryData | null> {
    if (!isTauriRuntime()) return null;
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Select Music Folder",
    });
    if (typeof selected === "string" && selected.length > 0) {
      return invoke<LibraryData>("scan_folder", { folder: selected });
    }
    return null;
  },

  async pickAndAddFiles(): Promise<LibraryData | null> {
    if (!isTauriRuntime()) return null;
    const selected = await open({
      directory: false,
      multiple: true,
      title: "Add Audio Files",
      filters: [
        {
          name: "Audio Files",
          extensions: ["mp3", "flac", "wav", "ogg", "m4a", "aac", "opus"],
        },
      ],
    });
    if (Array.isArray(selected) && selected.length > 0) {
      return invoke<LibraryData>("add_files", { paths: selected });
    }
    return null;
  },

  async addPaths(paths: string[]): Promise<LibraryData> {
    return invoke<LibraryData>("add_files", { paths });
  },

  async rescanLibrary(): Promise<LibraryData> {
    return invoke<LibraryData>("rescan_library");
  },

  async removeFolder(folder: string): Promise<LibraryData> {
    return invoke<LibraryData>("remove_folder", { folder });
  },

  async getTrackArtwork(path: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("get_track_artwork", { path });
  },

  async createPlaylist(name: string): Promise<Playlist> {
    return invoke<Playlist>("create_playlist", { name });
  },

  async deletePlaylist(playlistId: string): Promise<LibraryData> {
    return invoke<LibraryData>("delete_playlist", { playlistId });
  },

  async addTrackToPlaylist(playlistId: string, trackId: string): Promise<LibraryData> {
    return invoke<LibraryData>("add_track_to_playlist", { playlistId, trackId });
  },

  async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<LibraryData> {
    return invoke<LibraryData>("remove_track_from_playlist", { playlistId, trackId });
  },

  async exportPlaylistM3u(playlistId: string, defaultName: string): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    const targetPath = await save({
      title: "Export M3U Playlist",
      defaultPath: `${defaultName}.m3u`,
      filters: [{ name: "M3U Playlist", extensions: ["m3u", "m3u8"] }],
    });
    if (!targetPath) return false;
    await invoke("export_playlist_m3u", { playlistId, targetPath });
    return true;
  },

  async importPlaylistM3u(): Promise<LibraryData | null> {
    if (!isTauriRuntime()) return null;
    const selected = await open({
      directory: false,
      multiple: false,
      title: "Import M3U Playlist",
      filters: [{ name: "M3U Playlist", extensions: ["m3u", "m3u8"] }],
    });
    if (typeof selected === "string" && selected.length > 0) {
      return invoke<LibraryData>("import_playlist_m3u", { m3uPath: selected });
    }
    return null;
  },

  async playTrack(trackId: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("play_track", { trackId });
  },

  async pause(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("pause_playback");
  },

  async resume(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("resume_playback");
  },

  async stop(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("stop_playback");
  },

  async seek(positionSecs: number): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("seek_playback", { positionSecs });
  },

  async setVolume(volume: number): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("set_volume", { volume });
  },

  async getPlaybackState(): Promise<PlaybackState> {
    if (!isTauriRuntime()) {
      return {
        currentTrackId: null,
        isPlaying: false,
        isPaused: false,
        positionSecs: 0,
        durationSecs: 0,
        volume: 0.85,
        ended: false,
        error: null,
      };
    }
    return invoke<PlaybackState>("get_playback_state");
  },

  async minimizeWindow(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  },

  async toggleMaximizeWindow(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().toggleMaximize();
  },

  async closeWindow(): Promise<void> {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().close();
  },
};
