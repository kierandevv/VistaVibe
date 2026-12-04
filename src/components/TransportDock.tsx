import {
  Disc3,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PlaybackState, RepeatMode, Track } from "../types";
import { formatDuration } from "../utils";

interface TransportDockProps {
  currentTrack: Track | null;
  artworkUrl: string | null;
  playback: PlaybackState;
  eqLevels: [number, number, number, number];
  shuffle: boolean;
  repeatMode: RepeatMode;
  queueOpen: boolean;
  manualQueueCount: number;
  onToggleQueue: () => void;
  onOpenVisualizer: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (secs: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
}

export function TransportDock({
  currentTrack,
  artworkUrl,
  playback,
  eqLevels,
  shuffle,
  repeatMode,
  queueOpen,
  manualQueueCount,
  onToggleQueue,
  onOpenVisualizer,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
}: TransportDockProps) {
  const duration = playback.durationSecs || currentTrack?.durationSecs || 0;
  const position = Math.min(playback.positionSecs, duration || playback.positionSecs);
  const progressPct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;

  return (
    <footer className="aero-dock">
      {/* Left: Now Playing */}
      <div className="dock-now-playing">
        <div className="jewel-art">
          {artworkUrl ? (
            <img src={artworkUrl} alt={currentTrack?.album ?? "Album cover"} />
          ) : (
            <Disc3 size={30} color="#ffffff" strokeWidth={1.7} />
          )}
        </div>
        <div className="now-meta">
          <div className="now-title" title={currentTrack?.title ?? "Ready to Play"}>
            {currentTrack ? currentTrack.title : "VistaVibe Ready"}
          </div>
          <div className="now-artist">
            {currentTrack ? currentTrack.artist : "Select a track to begin"}
          </div>
          {currentTrack && (
            <div className="now-album">
              {currentTrack.album} • {currentTrack.format}
            </div>
          )}
        </div>
      </div>

      {/* Center: Transport Orb & Seek */}
      <div className="dock-center">
        <div className="transport-row">
          <button
            type="button"
            className={`pill-ctrl ${shuffle ? "active" : ""}`}
            title={shuffle ? "Shuffle: On" : "Shuffle: Off"}
            onClick={onToggleShuffle}
          >
            <Shuffle size={14} />
          </button>

          <button
            type="button"
            className="pill-ctrl"
            title="Previous Track"
            onClick={onPrev}
          >
            <SkipBack size={15} />
          </button>

          <button
            type="button"
            className="play-orb"
            title={playback.isPlaying ? "Pause (Space)" : "Play (Space)"}
            onClick={onTogglePlay}
          >
            {playback.isPlaying ? (
              <Pause size={21} fill="#ffffff" />
            ) : (
              <Play size={21} fill="#ffffff" style={{ marginLeft: 2 }} />
            )}
          </button>

          <button
            type="button"
            className="pill-ctrl"
            title="Next Track"
            onClick={onNext}
          >
            <SkipForward size={15} />
          </button>

          <button
            type="button"
            className={`pill-ctrl ${repeatMode !== "off" ? "active" : ""}`}
            title={`Repeat: ${repeatMode}`}
            onClick={onCycleRepeat}
          >
            {repeatMode === "one" ? <Repeat1 size={14} /> : <Repeat size={14} />}
          </button>
        </div>

        <div className="seek-row">
          <span className="time-label">{formatDuration(position)}</span>
          <input
            type="range"
            className="aero-range"
            min={0}
            max={duration || 1}
            step={0.5}
            value={position}
            disabled={!currentTrack}
            onChange={(e) => onSeek(Number(e.target.value))}
            style={{
              background: `linear-gradient(90deg, var(--accent) 0%, var(--accent-deep) ${progressPct}%, rgba(4, 24, 46, 0.52) ${progressPct}%)`,
            }}
          />
          <span className="time-label right">{formatDuration(duration)}</span>
        </div>
      </div>

      {/* Right: Queue, Live Mini Visualizer & Volume */}
      <div className="dock-right">
        <button
          type="button"
          className={`pill-ctrl ${queueOpen ? "active" : ""}`}
          title={
            manualQueueCount > 0
              ? `Up Next Queue (${manualQueueCount} queued)`
              : "Up Next Queue"
          }
          onClick={onToggleQueue}
          style={{ position: "relative" }}
        >
          <ListMusic size={14} />
        </button>

        <button
          type="button"
          className="mini-eq"
          title="Open Frutiger Aero Visualizer"
          onClick={onOpenVisualizer}
          style={{
            background: "transparent",
            border: "none",
            cursor: "pointer",
          }}
        >
          {eqLevels.map((lvl, idx) => (
            <span
              key={idx}
              className="eq-bar"
              style={{
                height: `${Math.max(4, Math.round(lvl * 22))}px`,
                transition: "height 60ms linear",
              }}
            />
          ))}
        </button>

        <div className="volume-wrap">
          <button
            type="button"
            className="mini-icon-btn"
            title={playback.volume === 0 ? "Unmute" : "Mute"}
            onClick={onToggleMute}
          >
            {playback.volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            className="aero-range"
            min={0}
            max={1}
            step={0.01}
            value={playback.volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            style={{
              background: `linear-gradient(90deg, var(--accent) 0%, var(--accent-deep) ${
                playback.volume * 100
              }%, rgba(4, 24, 46, 0.52) ${playback.volume * 100}%)`,
            }}
          />
        </div>
      </div>
    </footer>
  );
}
