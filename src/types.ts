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
  favorite?: boolean;
  playCount?: number;
  lastPlayedAt?: number | null;
}

export interface LyricLine {
  timeSecs: number | null;
  text: string;
}

export interface LyricsData {
  synced: boolean;
  source: string;
  lines: LyricLine[];
}

export interface RadioStation {
  id: string;
  name: string;
  url: string;
  tags: string;
  country?: string;
  bitrate?: number;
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

export type AeroTheme = "sky" | "aurora" | "meadow" | "aqua" | "midnight";
export type VisualizerMode = "aurora" | "spectrum" | "bubbles";
export type RepeatMode = "off" | "all" | "one";
export type SortField = "title" | "artist" | "album" | "duration" | "added";

export type ActiveView =
  | { type: "all" }
  | { type: "favorites" }
  | { type: "recent" }
  | { type: "visualizer" }
  | { type: "lyrics" }
  | { type: "equalizer" }
  | { type: "radio" }
  | { type: "albums" }
  | { type: "album"; album: string; artist: string }
  | { type: "artists" }
  | { type: "artist"; artist: string }
  | { type: "folders" }
  | { type: "playlist"; playlistId: string };
