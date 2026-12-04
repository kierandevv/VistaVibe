import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  Disc3,
  Download,
  FileAudio,
  FolderOpen,
  FolderPlus,
  ListEnd,
  ListPlus,
  Music2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  Users,
} from "lucide-react";
import { api, isTauriRuntime } from "./api";
import { AeroBackdrop } from "./components/AeroBackdrop";
import { AeroEqualizer } from "./components/AeroEqualizer";
import { AeroVisualizer } from "./components/AeroVisualizer";
import { AlbumArt } from "./components/AlbumArt";
import { QueueDrawer } from "./components/QueueDrawer";
import { Sidebar } from "./components/Sidebar";
import { Titlebar } from "./components/Titlebar";
import { TransportDock } from "./components/TransportDock";
import type {
  ActiveView,
  AeroTheme,
  EqSettings,
  LibraryData,
  PlaybackState,
  RepeatMode,
  SortField,
  SpectrumData,
  Track,
} from "./types";
import { formatDuration, formatTotalDuration } from "./utils";

const EMPTY_LIBRARY: LibraryData = {
  folders: [],
  tracks: [],
  playlists: [],
};

const INITIAL_PLAYBACK: PlaybackState = {
  currentTrackId: null,
  isPlaying: false,
  isPaused: false,
  positionSecs: 0,
  durationSecs: 0,
  volume: 0.85,
  ended: false,
  error: null,
};

export function App() {
  const [theme, setTheme] = useState<AeroTheme>(() => {
    const saved = localStorage.getItem("vistavibe-theme") as AeroTheme | null;
    return saved ?? "aurora";
  });
  const [library, setLibrary] = useState<LibraryData>(EMPTY_LIBRARY);
  const [activeView, setActiveView] = useState<ActiveView>({ type: "all" });
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("title");
  const [playback, setPlayback] = useState<PlaybackState>(INITIAL_PLAYBACK);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [artworkUrl, setArtworkUrl] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const [eq, setEq] = useState<EqSettings>(() => {
    try {
      const raw = localStorage.getItem("vistavibe-eq");
      if (raw) {
        const parsed = JSON.parse(raw) as EqSettings;
        if (Array.isArray(parsed.gainsDb) && parsed.gainsDb.length === 10) {
          return parsed;
        }
      }
    } catch {
      // ignore invalid saved eq
    }
    return { enabled: false, gainsDb: new Array(10).fill(0) };
  });
  const [manualQueueIds, setManualQueueIds] = useState<string[]>([]);
  const [eqLevels, setEqLevels] = useState<[number, number, number, number]>([0, 0, 0, 0]);

  const spectrumRef = useRef<SpectrumData>({
    bands: new Array(32).fill(0),
    bass: 0,
    isPlaying: false,
  });
  const prevVolumeRef = useRef(0.85);
  const handledEndedRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    localStorage.setItem("vistavibe-theme", theme);
  }, [theme]);

  // Sync saved EQ settings into the Rust audio engine on startup
  useEffect(() => {
    localStorage.setItem("vistavibe-eq", JSON.stringify(eq));
    void api.setEq(eq);
  }, [eq]);

  const handleToggleMiniMode = useCallback(() => {
    setMiniMode((prev) => {
      const next = !prev;
      void api.setMiniMode(next);
      return next;
    });
  }, []);

  // Initial library load
  useEffect(() => {
    void api
      .getLibrary()
      .then((data) => setLibrary(data))
      .catch((err) => showToast(`Failed to load library: ${String(err)}`));
  }, [showToast]);

  // Drag-and-drop files or folders onto window
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    void getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "drop" && event.payload.paths.length > 0) {
          setIsBusy(true);
          try {
            const updated = await api.addPaths(event.payload.paths);
            setLibrary(updated);
            showToast(`Added audio from ${event.payload.paths.length} dropped item(s)`);
          } catch (err) {
            showToast(`Drop failed: ${String(err)}`);
          } finally {
            setIsBusy(false);
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [showToast]);

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of library.tracks) {
      map.set(t.id, t);
    }
    return map;
  }, [library.tracks]);

  const currentTrack = playback.currentTrackId
    ? trackMap.get(playback.currentTrackId) ?? null
    : null;

  // Fetch artwork whenever current track changes
  useEffect(() => {
    if (!currentTrack || !currentTrack.hasArtwork) {
      setArtworkUrl(null);
      return;
    }
    let cancelled = false;
    void api.getTrackArtwork(currentTrack.path).then((url) => {
      if (!cancelled) setArtworkUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.path, currentTrack?.hasArtwork]);

  // Derived Albums & Artists (keep first track with artwork for each album cover)
  const albums = useMemo(() => {
    const map = new Map<
      string,
      {
        album: string;
        artist: string;
        count: number;
        samplePath: string;
        hasArtwork: boolean;
      }
    >();
    for (const t of library.tracks) {
      const key = `${t.album}:::${t.artist}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.hasArtwork && t.hasArtwork) {
          existing.samplePath = t.path;
          existing.hasArtwork = true;
        }
      } else {
        map.set(key, {
          album: t.album,
          artist: t.artist,
          count: 1,
          samplePath: t.path,
          hasArtwork: t.hasArtwork,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
  }, [library.tracks]);

  const artists = useMemo(() => {
    const map = new Map<string, { artist: string; count: number; albums: Set<string> }>();
    for (const t of library.tracks) {
      const existing = map.get(t.artist);
      if (existing) {
        existing.count += 1;
        existing.albums.add(t.album);
      } else {
        map.set(t.artist, { artist: t.artist, count: 1, albums: new Set([t.album]) });
      }
    }
    return Array.from(map.values())
      .map((a) => ({ artist: a.artist, count: a.count, albumCount: a.albums.size }))
      .sort((a, b) => a.artist.localeCompare(b.artist));
  }, [library.tracks]);

  // Visible tracks for the current view
  const visibleTracks = useMemo(() => {
    let list: Track[] = [];
    if (activeView.type === "all") {
      list = library.tracks;
    } else if (activeView.type === "album") {
      list = library.tracks.filter(
        (t) => t.album === activeView.album && t.artist === activeView.artist
      );
    } else if (activeView.type === "artist") {
      list = library.tracks.filter((t) => t.artist === activeView.artist);
    } else if (activeView.type === "playlist") {
      const pl = library.playlists.find((p) => p.id === activeView.playlistId);
      if (pl) {
        list = pl.trackIds
          .map((id) => trackMap.get(id))
          .filter((t): t is Track => Boolean(t));
      }
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q)
      );
    }

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case "artist":
          return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
        case "album":
          return (
            a.album.localeCompare(b.album) ||
            (a.trackNumber ?? 999) - (b.trackNumber ?? 999) ||
            a.title.localeCompare(b.title)
          );
        case "duration":
          return b.durationSecs - a.durationSecs;
        case "added":
          return b.addedAt - a.addedAt;
        case "title":
        default:
          return a.title.localeCompare(b.title);
      }
    });
    return sorted;
  }, [activeView, library.tracks, library.playlists, trackMap, search, sortBy]);

  const queueTracks = visibleTracks.length > 0 ? visibleTracks : library.tracks;

  const manualQueueTracks = useMemo(
    () =>
      manualQueueIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t)),
    [manualQueueIds, trackMap]
  );

  const upNextTracks = useMemo(() => {
    if (queueTracks.length === 0) return [];
    const idx = queueTracks.findIndex((t) => t.id === playback.currentTrackId);
    if (idx === -1) return queueTracks;
    const after = queueTracks.slice(idx + 1);
    return repeatMode === "all" ? [...after, ...queueTracks.slice(0, idx)] : after;
  }, [queueTracks, playback.currentTrackId, repeatMode]);

  const enqueueTrack = useCallback(
    (track: Track) => {
      setManualQueueIds((prev) => [...prev, track.id]);
      showToast(`Added "${track.title}" to Up Next`);
    },
    [showToast]
  );

  const playTrackById = useCallback(
    async (trackId: string) => {
      handledEndedRef.current = false;
      try {
        await api.playTrack(trackId);
        const st = await api.getPlaybackState();
        setPlayback(st);
      } catch (err) {
        showToast(`Playback error: ${String(err)}`);
      }
    },
    [showToast]
  );

  const handleNext = useCallback(() => {
    if (manualQueueIds.length > 0) {
      const [nextId, ...rest] = manualQueueIds;
      setManualQueueIds(rest);
      void playTrackById(nextId);
      return;
    }

    if (queueTracks.length === 0) return;
    if (shuffle && queueTracks.length > 1) {
      const candidates = queueTracks.filter((t) => t.id !== playback.currentTrackId);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      if (pick) void playTrackById(pick.id);
      return;
    }

    const idx = queueTracks.findIndex((t) => t.id === playback.currentTrackId);
    if (idx === -1) {
      void playTrackById(queueTracks[0].id);
    } else if (idx + 1 < queueTracks.length) {
      void playTrackById(queueTracks[idx + 1].id);
    } else if (repeatMode === "all") {
      void playTrackById(queueTracks[0].id);
    }
  }, [manualQueueIds, queueTracks, shuffle, playback.currentTrackId, repeatMode, playTrackById]);

  const handlePrev = useCallback(() => {
    if (queueTracks.length === 0) return;
    if (playback.positionSecs > 3 && playback.currentTrackId) {
      void api.seek(0);
      return;
    }
    const idx = queueTracks.findIndex((t) => t.id === playback.currentTrackId);
    if (idx <= 0) {
      void playTrackById(queueTracks[queueTracks.length - 1].id);
    } else {
      void playTrackById(queueTracks[idx - 1].id);
    }
  }, [queueTracks, playback.positionSecs, playback.currentTrackId, playTrackById]);

  const handleTogglePlay = useCallback(() => {
    if (playback.isPlaying) {
      void api.pause().then(() => api.getPlaybackState().then(setPlayback));
    } else if (playback.isPaused && playback.currentTrackId) {
      void api.resume().then(() => api.getPlaybackState().then(setPlayback));
    } else if (queueTracks.length > 0) {
      void playTrackById(playback.currentTrackId ?? queueTracks[0].id);
    }
  }, [playback.isPlaying, playback.isPaused, playback.currentTrackId, queueTracks, playTrackById]);

  // Listen to live Rust FFT spectrum frames
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<SpectrumData>("spectrum-frame", (event) => {
      const data = event.payload;
      spectrumRef.current = data;
      const b = data.bands;
      if (b && b.length >= 24) {
        setEqLevels([
          (b[1] + b[2] + b[3]) / 3,
          (b[6] + b[8] + b[10]) / 3,
          (b[14] + b[16] + b[18]) / 3,
          (b[22] + b[25] + b[28]) / 3,
        ]);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Poll Rust audio engine state smoothly
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setInterval(async () => {
      const st = await api.getPlaybackState();
      setPlayback(st);
      if (st.error) {
        showToast(st.error);
      }
      if (st.ended && !handledEndedRef.current) {
        handledEndedRef.current = true;
        if (repeatMode === "one" && st.currentTrackId) {
          void playTrackById(st.currentTrackId);
        } else {
          handleNext();
        }
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [repeatMode, playTrackById, handleNext, showToast]);

  // Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleTogglePlay]);

  // Library actions
  const handleAddFolder = async () => {
    setIsBusy(true);
    try {
      const updated = await api.pickAndScanFolder();
      if (updated) {
        setLibrary(updated);
        showToast(`Library updated (${updated.tracks.length} tracks)`);
      }
    } catch (err) {
      showToast(`Scan failed: ${String(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddFiles = async () => {
    setIsBusy(true);
    try {
      const updated = await api.pickAndAddFiles();
      if (updated) {
        setLibrary(updated);
        showToast(`Library updated (${updated.tracks.length} tracks)`);
      }
    } catch (err) {
      showToast(`Import failed: ${String(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleRescan = async () => {
    setIsBusy(true);
    try {
      const updated = await api.rescanLibrary();
      setLibrary(updated);
      showToast(`Rescanned folders (${updated.tracks.length} tracks)`);
    } catch (err) {
      showToast(`Rescan failed: ${String(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleRemoveFolder = async (folder: string) => {
    try {
      const updated = await api.removeFolder(folder);
      setLibrary(updated);
      showToast("Removed folder from library");
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
  };

  const handleCreatePlaylist = async (name: string) => {
    try {
      const created = await api.createPlaylist(name);
      const updated = await api.getLibrary();
      setLibrary(updated);
      setActiveView({ type: "playlist", playlistId: created.id });
      showToast(`Created playlist "${created.name}"`);
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    try {
      const updated = await api.deletePlaylist(playlistId);
      setLibrary(updated);
      if (activeView.type === "playlist" && activeView.playlistId === playlistId) {
        setActiveView({ type: "all" });
      }
      showToast("Playlist deleted");
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
  };

  const handleImportM3u = async () => {
    try {
      const updated = await api.importPlaylistM3u();
      if (updated) {
        setLibrary(updated);
        showToast("Imported M3U playlist");
      }
    } catch (err) {
      showToast(`Import failed: ${String(err)}`);
    }
  };

  const handleExportM3u = async (playlistId: string, name: string) => {
    try {
      const ok = await api.exportPlaylistM3u(playlistId, name);
      if (ok) showToast(`Exported "${name}.m3u"`);
    } catch (err) {
      showToast(`Export failed: ${String(err)}`);
    }
  };

  const handleAddToPlaylist = async (playlistId: string, trackId: string) => {
    try {
      const updated = await api.addTrackToPlaylist(playlistId, trackId);
      setLibrary(updated);
      setPlaylistMenuTrackId(null);
      showToast("Added track to playlist");
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
  };

  const handleRemoveFromPlaylist = async (playlistId: string, trackId: string) => {
    try {
      const updated = await api.removeTrackFromPlaylist(playlistId, trackId);
      setLibrary(updated);
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
  };

  const handleVolumeChange = (vol: number) => {
    if (vol > 0) prevVolumeRef.current = vol;
    setPlayback((p) => ({ ...p, volume: vol }));
    void api.setVolume(vol);
  };

  const handleToggleMute = () => {
    if (playback.volume > 0) {
      prevVolumeRef.current = playback.volume;
      handleVolumeChange(0);
    } else {
      handleVolumeChange(prevVolumeRef.current || 0.85);
    }
  };

  const cycleRepeat = () => {
    setRepeatMode((m) => (m === "off" ? "all" : m === "all" ? "one" : "off"));
  };

  // Heading info
  const activePlaylist =
    activeView.type === "playlist"
      ? library.playlists.find((p) => p.id === activeView.playlistId) ?? null
      : null;

  const headingTitle =
    activeView.type === "all"
      ? "All Tracks"
      : activeView.type === "visualizer"
      ? "Frutiger Aero Visualizer"
      : activeView.type === "equalizer"
      ? "10-Band Aero Equalizer"
      : activeView.type === "albums"
      ? "Albums"
      : activeView.type === "album"
      ? activeView.album
      : activeView.type === "artists"
      ? "Artists"
      : activeView.type === "artist"
      ? activeView.artist
      : activeView.type === "folders"
      ? "Music Folders"
      : activePlaylist?.name ?? "Playlist";

  const totalSecs = visibleTracks.reduce((acc, t) => acc + t.durationSecs, 0);

  return (
    <div className="aero-shell" data-theme={theme}>
      <AeroBackdrop />
      <Titlebar
        theme={theme}
        onChangeTheme={setTheme}
        miniMode={miniMode}
        onToggleMiniMode={handleToggleMiniMode}
      />

      {miniMode ? (
        <div className="mini-player-body">
          <div className="jewel-art" style={{ width: 54, height: 54 }}>
            {artworkUrl ? (
              <img src={artworkUrl} alt={currentTrack?.album ?? "Album cover"} />
            ) : (
              <Disc3 size={26} color="#ffffff" strokeWidth={1.7} />
            )}
          </div>
          <div className="now-meta" style={{ flex: 1 }}>
            <div className="now-title" title={currentTrack?.title ?? "VistaVibe Ready"}>
              {currentTrack ? currentTrack.title : "VistaVibe Ready"}
            </div>
            <div className="now-artist">
              {currentTrack ? currentTrack.artist : "Play a track"}
            </div>
          </div>
          <div className="mini-player-controls">
            <button
              type="button"
              className="pill-ctrl"
              title="Previous"
              onClick={handlePrev}
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="play-orb"
              style={{ width: 42, height: 42 }}
              title={playback.isPlaying ? "Pause" : "Play"}
              onClick={handleTogglePlay}
            >
              {playback.isPlaying ? (
                <Pause size={18} fill="#ffffff" />
              ) : (
                <Play size={18} fill="#ffffff" style={{ marginLeft: 2 }} />
              )}
            </button>
            <button
              type="button"
              className="pill-ctrl"
              title="Next"
              onClick={handleNext}
            >
              <SkipForward size={14} />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="aero-workspace">
        <Sidebar
          activeView={activeView}
          onSelectView={(v) => {
            setActiveView(v);
            setPlaylistMenuTrackId(null);
          }}
          trackCount={library.tracks.length}
          albumCount={albums.length}
          artistCount={artists.length}
          folderCount={library.folders.length}
          playlists={library.playlists}
          onAddFolder={() => void handleAddFolder()}
          onAddFiles={() => void handleAddFiles()}
          onRescan={() => void handleRescan()}
          onCreatePlaylist={(name) => void handleCreatePlaylist(name)}
          onDeletePlaylist={(id) => void handleDeletePlaylist(id)}
          onImportM3u={() => void handleImportM3u()}
          eqEnabled={eq.enabled}
          isBusy={isBusy}
        />

        <main className="glass-panel aero-main">
          <div className="main-header">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {(activeView.type === "album" || activeView.type === "artist") && (
                <button
                  type="button"
                  className="pill-ctrl"
                  onClick={() =>
                    setActiveView({
                      type: activeView.type === "album" ? "albums" : "artists",
                    })
                  }
                  title="Back"
                >
                  <ArrowLeft size={15} />
                </button>
              )}
              <div className="main-heading">
                <h1>{headingTitle}</h1>
                <p>
                  {activeView.type === "visualizer"
                    ? "Real-time Rust FFT audio spectrum"
                    : activeView.type === "equalizer"
                    ? eq.enabled
                      ? "Live 10-band biquad DSP active"
                      : "Bypassed — toggle EQ Active or pick a preset"
                    : activeView.type === "albums"
                    ? `${albums.length} album(s)`
                    : activeView.type === "artists"
                    ? `${artists.length} artist(s)`
                    : activeView.type === "folders"
                    ? `${library.folders.length} watched folder(s)`
                    : `${visibleTracks.length} track(s) • ${formatTotalDuration(totalSecs)}`}
                </p>
              </div>
            </div>

            <div className="main-toolbar">
              {activePlaylist && (
                <button
                  type="button"
                  className="aero-btn subtle"
                  onClick={() => void handleExportM3u(activePlaylist.id, activePlaylist.name)}
                >
                  <Download size={14} />
                  <span>Export .m3u</span>
                </button>
              )}

              {activeView.type !== "folders" &&
                activeView.type !== "visualizer" &&
                activeView.type !== "equalizer" && (
                <div className="search-wrap">
                  <Search size={14} />
                  <input
                    type="text"
                    className="aero-input"
                    placeholder="Search music..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              )}

              {(activeView.type === "all" ||
                activeView.type === "album" ||
                activeView.type === "artist" ||
                activeView.type === "playlist") && (
                <select
                  className="aero-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortField)}
                  aria-label="Sort tracks"
                >
                  <option value="title">Sort: Title</option>
                  <option value="artist">Sort: Artist</option>
                  <option value="album">Sort: Album</option>
                  <option value="duration">Sort: Duration</option>
                  <option value="added">Sort: Added</option>
                </select>
              )}
            </div>
          </div>

          <div
            className="main-scroll"
            style={
              activeView.type === "visualizer"
                ? { display: "flex", padding: "12px" }
                : undefined
            }
          >
            {/* Live Visualizer View */}
            {activeView.type === "visualizer" ? (
              <AeroVisualizer
                spectrumRef={spectrumRef}
                theme={theme}
                currentTrack={currentTrack}
                artworkUrl={artworkUrl}
              />
            ) : activeView.type === "equalizer" ? (
              <AeroEqualizer eq={eq} onChange={setEq} />
            ) : activeView.type === "folders" ? (
              library.folders.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-orb">
                    <FolderOpen size={34} color="#ffffff" />
                  </div>
                  <h2>No Watched Folders Yet</h2>
                  <p>
                    Add a music folder and VistaVibe will scan all MP3, FLAC, WAV, OGG, and M4A
                    files automatically.
                  </p>
                  <button
                    type="button"
                    className="aero-btn"
                    onClick={() => void handleAddFolder()}
                  >
                    <FolderPlus size={15} />
                    <span>Add Music Folder</span>
                  </button>
                </div>
              ) : (
                <div>
                  {library.folders.map((folder) => (
                    <div key={folder} className="folder-item">
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <FolderOpen size={18} />
                        <span className="folder-path">{folder}</span>
                      </div>
                      <button
                        type="button"
                        className="aero-btn subtle danger"
                        onClick={() => void handleRemoveFolder(folder)}
                      >
                        <Trash2 size={14} />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : activeView.type === "albums" ? (
              albums.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-orb">
                    <Disc3 size={34} color="#ffffff" />
                  </div>
                  <h2>No Albums Found</h2>
                  <p>Add your local music folder to browse your collection by album.</p>
                </div>
              ) : (
                <div className="aero-grid">
                  {albums
                    .filter(
                      (a) =>
                        !search.trim() ||
                        a.album.toLowerCase().includes(search.toLowerCase()) ||
                        a.artist.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((a) => (
                      <div
                        key={`${a.album}-${a.artist}`}
                        className="aero-card"
                        onClick={() =>
                          setActiveView({
                            type: "album",
                            album: a.album,
                            artist: a.artist,
                          })
                        }
                      >
                        <AlbumArt
                          trackPath={a.samplePath}
                          hasArtwork={a.hasArtwork}
                          alt={a.album}
                          iconSize={48}
                        />
                        <div className="aero-card-title" title={a.album}>
                          {a.album}
                        </div>
                        <div className="aero-card-sub">
                          {a.artist} • {a.count} track{a.count === 1 ? "" : "s"}
                        </div>
                      </div>
                    ))}
                </div>
              )
            ) : activeView.type === "artists" ? (
              artists.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-orb">
                    <Users size={34} color="#ffffff" />
                  </div>
                  <h2>No Artists Found</h2>
                  <p>Add your local music folder to browse by artist.</p>
                </div>
              ) : (
                <div className="aero-grid">
                  {artists
                    .filter(
                      (a) =>
                        !search.trim() ||
                        a.artist.toLowerCase().includes(search.toLowerCase())
                    )
                    .map((a) => (
                      <div
                        key={a.artist}
                        className="aero-card"
                        onClick={() =>
                          setActiveView({ type: "artist", artist: a.artist })
                        }
                      >
                        <div className="aero-card-art">
                          <Users size={44} color="#ffffff" strokeWidth={1.5} />
                        </div>
                        <div className="aero-card-title" title={a.artist}>
                          {a.artist}
                        </div>
                        <div className="aero-card-sub">
                          {a.albumCount} album{a.albumCount === 1 ? "" : "s"} • {a.count}{" "}
                          track{a.count === 1 ? "" : "s"}
                        </div>
                      </div>
                    ))}
                </div>
              )
            ) : visibleTracks.length === 0 ? (
              <div className="empty-state">
                <div className="empty-orb">
                  <Music2 size={34} color="#ffffff" />
                </div>
                <h2>
                  {library.tracks.length === 0
                    ? "Welcome to VistaVibe"
                    : "No Matching Tracks"}
                </h2>
                <p>
                  {library.tracks.length === 0
                    ? "Drop audio files or folders anywhere on this window, or pick your music library to dive into crystal-clear Frutiger Aero audio."
                    : "Try clearing your search filter or adding tracks to this playlist."}
                </p>
                {library.tracks.length === 0 && (
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="aero-btn"
                      onClick={() => void handleAddFolder()}
                    >
                      <FolderPlus size={15} />
                      <span>Add Music Folder</span>
                    </button>
                    <button
                      type="button"
                      className="aero-btn subtle"
                      onClick={() => void handleAddFiles()}
                    >
                      <FileAudio size={15} />
                      <span>Add Audio Files</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {activeView.type === "album" && visibleTracks.length > 0 && (
                  <div className="album-hero">
                    <AlbumArt
                      trackPath={
                        visibleTracks.find((t) => t.hasArtwork)?.path ??
                        visibleTracks[0].path
                      }
                      hasArtwork={visibleTracks.some((t) => t.hasArtwork)}
                      alt={activeView.album}
                      iconSize={36}
                      className="album-hero-art"
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 18, fontWeight: 700 }}>{activeView.album}</div>
                      <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>
                        {activeView.artist} • {visibleTracks.length} track
                        {visibleTracks.length === 1 ? "" : "s"} •{" "}
                        {formatTotalDuration(totalSecs)}
                      </div>
                      <div style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          className="aero-btn"
                          onClick={() => void playTrackById(visibleTracks[0].id)}
                        >
                          <Play size={14} fill="#ffffff" />
                          <span>Play Album</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <table className="track-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>#</th>
                    <th>Title</th>
                    <th>Artist</th>
                    <th>Album</th>
                    <th style={{ width: 76 }}>Format</th>
                    <th style={{ width: 68 }}>Time</th>
                    <th style={{ width: 104, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTracks.map((track, idx) => {
                    const isCurrent = playback.currentTrackId === track.id;
                    return (
                      <tr
                        key={track.id}
                        className={`track-row ${isCurrent ? "playing" : ""}`}
                        onDoubleClick={() => void playTrackById(track.id)}
                        onClick={() => void playTrackById(track.id)}
                      >
                        <td>
                          {isCurrent && playback.isPlaying ? (
                            <span className="playing-bars" aria-label="Playing">
                              <span />
                              <span />
                              <span />
                            </span>
                          ) : isCurrent ? (
                            <Play size={13} fill="#ffffff" />
                          ) : (
                            idx + 1
                          )}
                        </td>
                        <td className="track-title-cell" title={track.title}>
                          {track.title}
                        </td>
                        <td className="track-sub-cell" title={track.artist}>
                          {track.artist}
                        </td>
                        <td className="track-sub-cell" title={track.album}>
                          {track.album}
                        </td>
                        <td>
                          <span className="format-badge">{track.format}</span>
                        </td>
                        <td style={{ fontVariantNumeric: "tabular-nums" }}>
                          {formatDuration(track.durationSecs)}
                        </td>
                        <td
                          className="track-actions-cell"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="mini-icon-btn"
                            title="Add to Up Next Queue"
                            onClick={() => enqueueTrack(track)}
                          >
                            <ListEnd size={14} />
                          </button>
                          {activePlaylist ? (
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="Remove from playlist"
                              onClick={() =>
                                void handleRemoveFromPlaylist(activePlaylist.id, track.id)
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          ) : library.playlists.length > 0 ? (
                            <div style={{ position: "relative", display: "inline-block" }}>
                              <button
                                type="button"
                                className="mini-icon-btn"
                                title="Add to playlist"
                                onClick={() =>
                                  setPlaylistMenuTrackId((curr) =>
                                    curr === track.id ? null : track.id
                                  )
                                }
                              >
                                <ListPlus size={15} />
                              </button>
                              {playlistMenuTrackId === track.id && (
                                <div
                                  style={{
                                    position: "absolute",
                                    right: 0,
                                    top: "100%",
                                    zIndex: 20,
                                    minWidth: 150,
                                    padding: 6,
                                    borderRadius: 10,
                                    background: "rgba(6, 36, 66, 0.94)",
                                    border: "1px solid rgba(255,255,255,0.45)",
                                    boxShadow: "0 8px 20px rgba(0,0,0,0.4)",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 3,
                                  }}
                                >
                                  {library.playlists.map((pl) => (
                                    <button
                                      key={pl.id}
                                      type="button"
                                      className="nav-item"
                                      style={{ padding: "6px 8px", fontSize: 12 }}
                                      onClick={() =>
                                        void handleAddToPlaylist(pl.id, track.id)
                                      }
                                    >
                                      {pl.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </>
            )}
          </div>
        </main>

        {queueOpen && (
          <QueueDrawer
            currentTrack={currentTrack}
            isPlaying={playback.isPlaying}
            manualQueue={manualQueueTracks}
            upNextTracks={upNextTracks}
            onPlayTrack={(trackId, fromManualIdx) => {
              if (fromManualIdx !== undefined) {
                setManualQueueIds((prev) => prev.filter((_, i) => i !== fromManualIdx));
              }
              void playTrackById(trackId);
            }}
            onRemoveManual={(idx) =>
              setManualQueueIds((prev) => prev.filter((_, i) => i !== idx))
            }
            onClearManual={() => setManualQueueIds([])}
            onClose={() => setQueueOpen(false)}
          />
        )}
      </div>

      <TransportDock
        currentTrack={currentTrack}
        artworkUrl={artworkUrl}
        playback={playback}
        eqLevels={eqLevels}
        shuffle={shuffle}
        repeatMode={repeatMode}
        queueOpen={queueOpen}
        manualQueueCount={manualQueueIds.length}
        onToggleQueue={() => setQueueOpen((o) => !o)}
        onOpenVisualizer={() => setActiveView({ type: "visualizer" })}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(secs) => {
          setPlayback((p) => ({ ...p, positionSecs: secs }));
          void api.seek(secs);
        }}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={cycleRepeat}
      />
        </>
      )}

      {toast && <div className="aero-toast">{toast}</div>}
    </div>
  );
}
export default App;
