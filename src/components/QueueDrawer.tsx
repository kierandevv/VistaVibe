import { ListMusic, Trash2, X } from "lucide-react";
import type { Track } from "../types";
import { formatDuration } from "../utils";
import { AlbumArt } from "./AlbumArt";

interface QueueDrawerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  manualQueue: Track[];
  upNextTracks: Track[];
  onPlayTrack: (trackId: string, fromManualIdx?: number) => void;
  onRemoveManual: (index: number) => void;
  onClearManual: () => void;
  onClose: () => void;
}

export function QueueDrawer({
  currentTrack,
  isPlaying,
  manualQueue,
  upNextTracks,
  onPlayTrack,
  onRemoveManual,
  onClearManual,
  onClose,
}: QueueDrawerProps) {
  return (
    <aside className="glass-panel queue-drawer">
      <div className="queue-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ListMusic size={16} />
          <h2>Up Next</h2>
        </div>
        <button
          type="button"
          className="mini-icon-btn"
          title="Close Queue"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="queue-scroll">
        {/* Now Playing */}
        <div className="queue-section-label">Now Playing</div>
        {currentTrack ? (
          <div className="queue-now-card">
            <AlbumArt
              trackPath={currentTrack.path}
              hasArtwork={currentTrack.hasArtwork}
              alt={currentTrack.album}
              iconSize={20}
              className="queue-thumb"
            />
            <div className="queue-item-meta">
              <div className="queue-item-title" title={currentTrack.title}>
                {currentTrack.title}
              </div>
              <div className="queue-item-sub" title={currentTrack.artist}>
                {currentTrack.artist}
              </div>
            </div>
            {isPlaying && (
              <span className="playing-bars" aria-label="Playing">
                <span />
                <span />
                <span />
              </span>
            )}
          </div>
        ) : (
          <div className="queue-empty">Nothing playing right now.</div>
        )}

        {/* Manually Queued Tracks */}
        {manualQueue.length > 0 && (
          <>
            <div className="queue-section-row">
              <span className="queue-section-label">Queued ({manualQueue.length})</span>
              <button
                type="button"
                className="mini-icon-btn"
                title="Clear queued tracks"
                onClick={onClearManual}
                style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <Trash2 size={12} />
                <span>Clear</span>
              </button>
            </div>
            <div className="queue-list">
              {manualQueue.map((track, idx) => (
                <div
                  key={`${track.id}-${idx}`}
                  className="queue-item"
                  onClick={() => onPlayTrack(track.id, idx)}
                >
                  <AlbumArt
                    trackPath={track.path}
                    hasArtwork={track.hasArtwork}
                    alt={track.album}
                    iconSize={16}
                    className="queue-thumb sm"
                  />
                  <div className="queue-item-meta">
                    <div className="queue-item-title" title={track.title}>
                      {track.title}
                    </div>
                    <div className="queue-item-sub" title={track.artist}>
                      {track.artist}
                    </div>
                  </div>
                  <span className="queue-time">{formatDuration(track.durationSecs)}</span>
                  <button
                    type="button"
                    className="mini-icon-btn"
                    title="Remove from queue"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveManual(idx);
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Upcoming From Library / Playlist */}
        <div className="queue-section-label" style={{ marginTop: 12 }}>
          Next From Library
        </div>
        {upNextTracks.length === 0 ? (
          <div className="queue-empty">End of current list.</div>
        ) : (
          <div className="queue-list">
            {upNextTracks.slice(0, 30).map((track) => (
              <div
                key={track.id}
                className="queue-item"
                onClick={() => onPlayTrack(track.id)}
              >
                <AlbumArt
                  trackPath={track.path}
                  hasArtwork={track.hasArtwork}
                  alt={track.album}
                  iconSize={16}
                  className="queue-thumb sm"
                />
                <div className="queue-item-meta">
                  <div className="queue-item-title" title={track.title}>
                    {track.title}
                  </div>
                  <div className="queue-item-sub" title={track.artist}>
                    {track.artist}
                  </div>
                </div>
                <span className="queue-time">{formatDuration(track.durationSecs)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
