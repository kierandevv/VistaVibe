import { useEffect, useMemo, useRef, useState } from "react";
import { CloudDownload, Disc3, Mic2, Save } from "lucide-react";
import { api } from "../api";
import type { LyricLine, LyricsData, Track } from "../types";

interface AeroLyricsProps {
  currentTrack: Track | null;
  artworkUrl: string | null;
  positionSecs: number;
  onSeek: (secs: number) => void;
}

interface LrcLibRecord {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const fetchedCache = new Map<string, { data: LyricsData; raw: string }>();

function parseLrcText(raw: string, source: string): LyricsData {
  const lines: LyricLine[] = [];
  let hasTimestamps = false;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    let rest = trimmed;
    const timestamps: number[] = [];
    while (rest.startsWith("[")) {
      const endIdx = rest.indexOf("]");
      if (endIdx === -1) break;
      const tag = rest.slice(1, endIdx);
      const colonIdx = tag.indexOf(":");
      if (colonIdx !== -1) {
        const mins = Number(tag.slice(0, colonIdx));
        const secs = Number(tag.slice(colonIdx + 1));
        if (Number.isFinite(mins) && Number.isFinite(secs)) {
          timestamps.push(mins * 60 + secs);
          hasTimestamps = true;
          rest = rest.slice(endIdx + 1);
          continue;
        }
      }
      break;
    }

    const text = rest.trim();
    if (timestamps.length > 0) {
      for (const ts of timestamps) {
        lines.push({ timeSecs: ts, text });
      }
    } else if (!trimmed.startsWith("[")) {
      lines.push({ timeSecs: null, text: trimmed });
    }
  }

  if (hasTimestamps) {
    lines.sort((a, b) => (a.timeSecs ?? 1e9) - (b.timeSecs ?? 1e9));
  }

  return { synced: hasTimestamps, source, lines };
}

function cleanQueryPart(s: string): string {
  return s
    .replace(/\s*[\[(][^\]\)]*[\])]/g, "")
    .replace(/\s+feat\..*$/i, "")
    .trim();
}

async function fetchLyricsFromLrcLib(track: Track): Promise<{ data: LyricsData; raw: string } | null> {
  const headers = { "User-Agent": "VistaVibe/0.1.1 (https://github.com/kierandevv/VistaVibe)" };

  // 1. Try exact match first
  try {
    const params = new URLSearchParams({
      track_name: track.title,
      artist_name: track.artist,
    });
    if (track.album && track.album !== "Unknown Album") {
      params.set("album_name", track.album);
    }
    if (track.durationSecs > 0) {
      params.set("duration", String(Math.round(track.durationSecs)));
    }
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, { headers });
    if (res.ok) {
      const rec = (await res.json()) as LrcLibRecord;
      const raw = rec.syncedLyrics || rec.plainLyrics;
      if (raw && raw.trim()) {
        return { data: parseLrcText(raw, "lrclib"), raw };
      }
    }
  } catch {
    // fall through to search
  }

  // 2. Fallback to fuzzy search with cleaned title & primary artist
  const cleanTitle = cleanQueryPart(track.title);
  const primaryArtist = cleanQueryPart(track.artist.split(",")[0] ?? track.artist);
  const searchParams = new URLSearchParams({
    q: `${primaryArtist} ${cleanTitle}`.trim(),
  });
  const searchRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
    headers,
  });
  if (!searchRes.ok) {
    throw new Error(`LRCLIB returned HTTP ${searchRes.status}`);
  }
  const results = (await searchRes.json()) as LrcLibRecord[];
  const best =
    results.find((r) => r.syncedLyrics && r.syncedLyrics.trim()) ??
    results.find((r) => r.plainLyrics && r.plainLyrics.trim());
  if (!best) return null;
  const raw = (best.syncedLyrics || best.plainLyrics) as string;
  return { data: parseLrcText(raw, "lrclib"), raw };
}

export function AeroLyrics({
  currentTrack,
  artworkUrl,
  positionSecs,
  onSeek,
}: AeroLyricsProps) {
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [fetchedRaw, setFetchedRaw] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchingOnline, setFetchingOnline] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setStatusMsg(null);
    setFetchedRaw(null);
    if (!currentTrack) {
      setLyrics(null);
      return;
    }

    const cached = fetchedCache.get(currentTrack.path);
    let cancelled = false;
    setLoading(true);
    void api
      .getTrackLyrics(currentTrack.path)
      .then((res) => {
        if (cancelled) return;
        if (res && res.lines.length > 0) {
          setLyrics(res);
        } else if (cached) {
          setLyrics(cached.data);
          setFetchedRaw(cached.raw);
        } else {
          setLyrics(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.path]);

  const handleFetchOnline = async () => {
    if (!currentTrack || fetchingOnline) return;
    setFetchingOnline(true);
    setStatusMsg(null);
    try {
      const res = await fetchLyricsFromLrcLib(currentTrack);
      if (res && res.data.lines.length > 0) {
        fetchedCache.set(currentTrack.path, res);
        setLyrics(res.data);
        setFetchedRaw(res.raw);
        setStatusMsg(
          res.data.synced ? "Loaded synced lyrics from LRCLIB" : "Loaded lyrics from LRCLIB"
        );
      } else {
        setStatusMsg("No matching lyrics found on LRCLIB for this track.");
      }
    } catch (err) {
      setStatusMsg(`Could not fetch lyrics: ${String(err)}`);
    } finally {
      setFetchingOnline(false);
    }
  };

  const handleSaveLocal = async () => {
    if (!currentTrack || !fetchedRaw) return;
    try {
      const saved = await api.saveTrackLyrics(currentTrack.path, fetchedRaw);
      setLyrics(saved);
      setFetchedRaw(null);
      fetchedCache.delete(currentTrack.path);
      setStatusMsg("Saved .lrc file next to your song!");
    } catch (err) {
      setStatusMsg(`Save failed: ${String(err)}`);
    }
  };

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
          Play a track to display local <code>.lrc</code> lyrics, embedded tags, or fetch
          synced lyrics online from LRCLIB.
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

        <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%", marginTop: 14 }}>
          <button
            type="button"
            className="aero-btn"
            onClick={() => void handleFetchOnline()}
            disabled={fetchingOnline}
          >
            <CloudDownload size={14} />
            <span>{fetchingOnline ? "Searching..." : "Fetch Online"}</span>
          </button>

          {fetchedRaw && (
            <button
              type="button"
              className="aero-btn subtle"
              onClick={() => void handleSaveLocal()}
              title="Save a matching .lrc file next to this song for offline playback"
            >
              <Save size={14} />
              <span>Save .lrc Locally</span>
            </button>
          )}
        </div>

        {statusMsg && (
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 8 }}>
            {statusMsg}
          </div>
        )}
      </div>

      <div className="lyrics-scroll">
        {loading ? (
          <div className="lyrics-placeholder">Loading lyrics...</div>
        ) : !lyrics || lyrics.lines.length === 0 ? (
          <div className="lyrics-placeholder">
            <Mic2 size={32} style={{ opacity: 0.7, marginBottom: 10 }} />
            <div style={{ fontWeight: 600, fontSize: 16 }}>No local lyrics found</div>
            <p
              style={{
                marginTop: 6,
                marginBottom: 14,
                fontSize: 13,
                color: "var(--text-muted)",
                maxWidth: 340,
              }}
            >
              Fetch synchronized lyrics online from LRCLIB in one click, or place a matching{" "}
              <code>.lrc</code> file next to the track.
            </p>
            <button
              type="button"
              className="aero-btn"
              onClick={() => void handleFetchOnline()}
              disabled={fetchingOnline}
            >
              <CloudDownload size={15} />
              <span>{fetchingOnline ? "Searching LRCLIB..." : "Fetch Synced Lyrics"}</span>
            </button>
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
