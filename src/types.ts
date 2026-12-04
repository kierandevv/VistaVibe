export interface Track {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  trackNumber: number | null;
  year: number | null;
  durationSecs: number;
  format: string;
  hasArtwork: boolean;
  addedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
}

export interface LibraryData {
  folders: string[];
  tracks: Track[];
  playlists: Playlist[];
}

export interface PlaybackState {
  currentTrackId: string | null;
  isPlaying: boolean;
  isPaused: boolean;
  positionSecs: number;
  durationSecs: number;
  volume: number;
  ended: boolean;
  error: string | null;
}

export interface EqSettings {
  enabled: boolean;
  gainsDb: number[];
}

export interface SpectrumData {
  bands: number[];
  bass: number;
  isPlaying: boolean;
}

export type AeroTheme = "aurora" | "meadow" | "aqua" | "midnight";
export type VisualizerMode = "aurora" | "spectrum" | "bubbles";
export type RepeatMode = "off" | "all" | "one";
export type SortField = "title" | "artist" | "album" | "duration" | "added";

export type ActiveView =
  | { type: "all" }
  | { type: "visualizer" }
  | { type: "equalizer" }
  | { type: "albums" }
  | { type: "album"; album: string; artist: string }
  | { type: "artists" }
  | { type: "artist"; artist: string }
  | { type: "folders" }
  | { type: "playlist"; playlistId: string };
