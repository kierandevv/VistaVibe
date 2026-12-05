import { useState } from "react";
import {
  Disc3,
  ListMusic,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PlaybackState, RadioStation, RepeatMode, Track } from "../types";
import { formatDuration } from "../utils";

interface TransportDockProps {
  currentTrack: Track | null;
  activeStation: RadioStation | null;
  isRadioPlaying: boolean;
  artworkUrl: string | null;
  playback: PlaybackState;
  eqLevels: [number, number, number, number];
  shuffle: boolean;
  repeatMode: RepeatMode;
  queueOpen: boolean;
  manualQueueCount: number;
  sleepRemainingSecs: number | null;
  onCycleSleepTimer: () => void;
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
  activeStation,
  isRadioPlaying,
  artworkUrl,
  playback,
  eqLevels,
  shuffle,
  repeatMode,
  queueOpen,
  manualQueueCount,
  sleepRemainingSecs,
  onCycleSleepTimer,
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
  const [scrubValue, setScrubValue] = useState<number | null>(null);

  const duration = playback.durationSecs || currentTrack?.durationSecs || 0;
  const livePosition = Math.min(playback.positionSecs, duration || playback.positionSecs);
  const position = scrubValue !== null ? scrubValue : livePosition;
  const progressPct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  const isAnythingPlaying = playback.isPlaying || isRadioPlaying;

  const commitSeek = (val: number) => {
    setScrubValue(null);
    onSeek(val);
  };

  return (
    <footer className="aero-dock">
      {/* Left: Now Playing */}
      <div className="dock-now-playing">
        <div className="jewel-art">
          {isRadioPlaying && activeStation ? (
            <Radio size={28} color="#ffffff" strokeWidth={1.8} />
          ) : artworkUrl ? (
            <img src={artworkUrl} alt={currentTrack?.album ?? "Album cover"} />
          ) : (
            <Disc3 size={30} color="#ffffff" strokeWidth={1.7} />
          )}
        </div>
        <div className="now-meta">
          <div
            className="now-title"
            title={
              isRadioPlaying && activeStation
                ? activeStation.name
                : currentTrack?.title ?? "Ready to Play"
            }
          >
            {isRadioPlaying && activeStation
              ? activeStation.name
              : currentTrack
              ? currentTrack.title
              : "VistaVibe Ready"}
          </div>
          <div className="now-artist">
            {isRadioPlaying && activeStation
              ? "Live Internet Radio"
              : currentTrack
              ? currentTrack.artist
              : "Select a track to begin"}
          </div>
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
            title={isAnythingPlaying ? "Pause (Space)" : "Play (Space)"}
            onClick={onTogglePlay}
          >
            {isAnythingPlaying ? (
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
            onPointerDown={() => setScrubValue(livePosition)}
            onChange={(e) => setScrubValue(Number(e.target.value))}
            onPointerUp={(e) => commitSeek(Number(e.currentTarget.value))}
            onKeyUp={(e) => {
              if (
                e.key === "ArrowLeft" ||
                e.key === "ArrowRight" ||
                e.key === "Home" ||
                e.key === "End"
              ) {
                commitSeek(Number(e.currentTarget.value));
              }
            }}
            style={{
              background: `linear-gradient(90deg, var(--accent) 0%, var(--accent-deep) ${progressPct}%, rgba(4, 24, 46, 0.52) ${progressPct}%)`,
            }}
          />
          <span className="time-label right">{formatDuration(duration)}</span>
        </div>
      </div>

      {/* Right: Sleep Timer, Queue, Live Mini Visualizer & Volume */}
      <div className="dock-right">
        <button
          type="button"
          className={`pill-ctrl ${sleepRemainingSecs !== null ? "active" : ""}`}
          title={
            sleepRemainingSecs !== null
              ? `Sleep Timer: ${formatDuration(sleepRemainingSecs)} left (click to cycle)`
              : "Sleep Timer: Off (click for 15 / 30 / 45 / 60 min)"
          }
          onClick={onCycleSleepTimer}
        >
          <Moon size={13} />
        </button>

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
