import { useEffect, useMemo, useRef, useState } from "react";
import { Disc3, Mic2 } from "lucide-react";
import { api } from "../api";
import type { LyricsData, Track } from "../types";

interface AeroLyricsProps {
  currentTrack: Track | null;
  artworkUrl: string | null;
  positionSecs: number;
  onSeek: (secs: number) => void;
}

export function AeroLyrics({
  currentTrack,
  artworkUrl,
  positionSecs,
  onSeek,
}: AeroLyricsProps) {
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [loading, setLoading] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void api
      .getTrackLyrics(currentTrack.path)
      .then((res) => {
        if (!cancelled) setLyrics(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.path]);

  const activeIdx = useMemo(() => {
    if (!lyrics || !lyrics.synced) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      const ts = lyrics.lines[i].timeSecs;
      if (ts !== null && positionSecs + 0.2 >= ts) {
        idx = i;
      } else if (ts !== null && ts > positionSecs + 0.2) {
        break;
      }
    }
    return idx;
  }, [lyrics, positionSecs]);

  useEffect(() => {
    if (activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeIdx]);

  if (!currentTrack) {
    return (
      <div className="empty-state">
        <div className="empty-orb">
          <Mic2 size={34} color="#ffffff" />
        </div>
        <h2>Synced Aero Lyrics</h2>
        <p>
          Play a track to display synchronized <code>.lrc</code> sidecar lyrics or embedded
          lyrics tags in glowing Frutiger Aero glass.
        </p>
      </div>
    );
  }

  return (
    <div className="lyrics-layout">
      <div className="lyrics-side">
        <div className="lyrics-art-frame">
          {artworkUrl ? (
            <img src={artworkUrl} alt={currentTrack.album} />
          ) : (
            <Disc3 size={56} color="#ffffff" strokeWidth={1.5} />
          )}
        </div>
        <div className="lyrics-track-title">{currentTrack.title}</div>
        <div className="lyrics-track-artist">{currentTrack.artist}</div>
        <div className="lyrics-track-album">{currentTrack.album}</div>
        {lyrics && (
          <span className="format-badge" style={{ marginTop: 10 }}>
            {lyrics.synced ? "Synced .LRC" : "Unsynced"} • {lyrics.source.toUpperCase()}
          </span>
        )}
      </div>

      <div className="lyrics-scroll">
        {loading ? (
          <div className="lyrics-placeholder">Loading lyrics...</div>
        ) : !lyrics || lyrics.lines.length === 0 ? (
          <div className="lyrics-placeholder">
            <Mic2 size={32} style={{ opacity: 0.7, marginBottom: 10 }} />
            <div style={{ fontWeight: 600, fontSize: 16 }}>No lyrics found for this track</div>
            <p style={{ marginTop: 6, fontSize: 13, color: "var(--text-muted)", maxWidth: 340 }}>
              Place a matching <code>.lrc</code> file next to the audio file (same filename),
              or embed lyrics in the file&apos;s ID3/Vorbis tags.
            </p>
          </div>
        ) : (
          <div className="lyrics-lines">
            {lyrics.lines.map((line, idx) => {
              const isActive = idx === activeIdx;
              const isPast = activeIdx !== -1 && idx < activeIdx;
              return (
                <button
                  key={idx}
                  ref={isActive ? activeLineRef : null}
                  type="button"
                  className={`lyric-line ${isActive ? "active" : ""} ${isPast ? "past" : ""}`}
                  onClick={() => {
                    if (line.timeSecs !== null) onSeek(line.timeSecs);
                  }}
                  disabled={line.timeSecs === null}
                >
                  {line.text || "♪"}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
