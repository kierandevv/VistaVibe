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
  GripVertical,
  Heart,
  ListEnd,
  ListPlus,
  Music2,
  Pause,
  Play,
  Radio,
  Search,
  SkipBack,
  SkipForward,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, isTauriRuntime } from "./api";
import { AeroBackdrop } from "./components/AeroBackdrop";
import { AeroEqualizer } from "./components/AeroEqualizer";
import { AeroLyrics } from "./components/AeroLyrics";
import { AeroRadio } from "./components/AeroRadio";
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
  RadioStation,
  RepeatMode,
  SortField,
  SpectrumData,
  Track,
} from "./types";
import { formatDuration, formatTotalDuration } from "./utils";

const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

function computeWebAutoPreamp(gainsDb: number[]): number {
  let maxBoost = 0;
  for (let i = 0; i < 10; i++) {
    const g = Math.max(0, gainsDb[i] ?? 0);
    const left = i > 0 ? Math.max(0, gainsDb[i - 1] ?? 0) : 0;
    const right = i < 9 ? Math.max(0, gainsDb[i + 1] ?? 0) : 0;
    const eff = g + 0.25 * (left + right);
    if (eff > maxBoost) maxBoost = eff;
  }
  if (maxBoost <= 0.1) return 1.0;
  const attenDb = Math.min(14, maxBoost * 0.85);
  return Math.pow(10, -attenDb / 20);
}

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
    const saved = localStorage.getItem("vistavibe-theme-v2") as AeroTheme | null;
    return saved ?? "sky";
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
  const [activeStation, setActiveStation] = useState<RadioStation | null>(null);
  const [isRadioPlaying, setIsRadioPlaying] = useState(false);
  const [sleepRemainingSecs, setSleepRemainingSecs] = useState<number | null>(null);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [draggedTrack, setDraggedTrack] = useState<{
    track: Track;
    width: number;
    left: number;
    offsetY: number;
    rowHeight: number;
  } | null>(null);

  const dragGhostRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    from: number | null;
    over: number | null;
    midpoints: number[];
    offsetY: number;
  }>({
    from: null,
    over: null,
    midpoints: [],
    offsetY: 24,
  });

  const radioAudioRef = useRef<HTMLAudioElement | null>(null);
  const radioFallbackRef = useRef<HTMLAudioElement | null>(null);
  const radioCtxRef = useRef<AudioContext | null>(null);
  const radioFiltersRef = useRef<BiquadFilterNode[]>([]);
  const radioPreampRef = useRef<GainNode | null>(null);
  const radioAnalyserRef = useRef<AnalyserNode | null>(null);
  const radioCorsOkRef = useRef(false);
  const isRadioPlayingRef = useRef(false);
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
    localStorage.setItem("vistavibe-theme-v2", theme);
  }, [theme]);

  // Sync saved EQ settings into both Rust audio engine and Web Audio Radio EQ
  useEffect(() => {
    localStorage.setItem("vistavibe-eq", JSON.stringify(eq));
    void api.setEq(eq);

    const preamp = radioPreampRef.current;
    const filters = radioFiltersRef.current;
    if (preamp && filters.length === 10) {
      preamp.gain.value = eq.enabled ? computeWebAutoPreamp(eq.gainsDb) : 1.0;
      for (let i = 0; i < 10; i++) {
        filters[i].gain.value = eq.enabled ? (eq.gainsDb[i] ?? 0) : 0;
      }
    }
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

  const stopRadio = useCallback(() => {
    if (radioAudioRef.current) {
      radioAudioRef.current.pause();
      radioAudioRef.current.src = "";
    }
    if (radioFallbackRef.current) {
      radioFallbackRef.current.pause();
      radioFallbackRef.current.src = "";
    }
    isRadioPlayingRef.current = false;
    setIsRadioPlaying(false);
    spectrumRef.current = { bands: new Array(32).fill(0), bass: 0, isPlaying: false };
    setEqLevels([0, 0, 0, 0]);
  }, []);

  const ensureRadioWebAudio = useCallback(
    (audio: HTMLAudioElement) => {
      if (radioCtxRef.current) return;
      const ctx = new AudioContext();
      const src = ctx.createMediaElementSource(audio);
      const preamp = ctx.createGain();
      const filters = EQ_FREQS.map((freq) => {
        const f = ctx.createBiquadFilter();
        f.type = "peaking";
        f.frequency.value = freq;
        f.Q.value = 1.414;
        f.gain.value = 0;
        return f;
      });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;

      src.connect(preamp);
      let node: AudioNode = preamp;
      for (const f of filters) {
        node.connect(f);
        node = f;
      }
      node.connect(analyser);
      analyser.connect(ctx.destination);

      preamp.gain.value = eq.enabled ? computeWebAutoPreamp(eq.gainsDb) : 1.0;
      for (let i = 0; i < 10; i++) {
        filters[i].gain.value = eq.enabled ? (eq.gainsDb[i] ?? 0) : 0;
      }

      radioCtxRef.current = ctx;
      radioPreampRef.current = preamp;
      radioFiltersRef.current = filters;
      radioAnalyserRef.current = analyser;
    },
    [eq]
  );

  const playStation = useCallback(
    async (station: RadioStation) => {
      void api.pause();
      if (!radioAudioRef.current) {
        const el = new Audio();
        el.crossOrigin = "anonymous";
        radioAudioRef.current = el;
      }
      const audio = radioAudioRef.current;
      audio.volume = playback.volume;
      setActiveStation(station);

      // Try CORS-enabled playback first so real Web Audio EQ & FFT Visualizer work
      if (radioFallbackRef.current) {
        radioFallbackRef.current.pause();
        radioFallbackRef.current.src = "";
      }
      try {
        audio.crossOrigin = "anonymous";
        ensureRadioWebAudio(audio);
        if (radioCtxRef.current?.state === "suspended") {
          await radioCtxRef.current.resume();
        }
        audio.src = station.url;
        await audio.play();
        radioCorsOkRef.current = true;
        isRadioPlayingRef.current = true;
        setIsRadioPlaying(true);
        showToast(`Streaming ${station.name}`);
      } catch {
        // Fallback for streams without CORS headers
        try {
          audio.pause();
          audio.src = "";
          if (!radioFallbackRef.current) {
            radioFallbackRef.current = new Audio();
          }
          const fallbackEl = radioFallbackRef.current;
          fallbackEl.volume = playback.volume;
          fallbackEl.src = station.url;
          await fallbackEl.play();
          radioCorsOkRef.current = false;
          isRadioPlayingRef.current = true;
          setIsRadioPlaying(true);
          showToast(`Streaming ${station.name}`);
        } catch (err) {
          isRadioPlayingRef.current = false;
          setIsRadioPlaying(false);
          showToast(`Stream failed: ${String(err)}`);
        }
      }
    },
    [playback.volume, ensureRadioWebAudio, showToast]
  );

  // Feed live Web Audio FFT (or smooth fallback) into Visualizer & dock mini-EQ when Radio is playing
  useEffect(() => {
    if (!isRadioPlaying) return;
    const freqBuf = new Uint8Array(256);
    const smoothed = new Float32Array(32);
    let phase = 0;

    const id = window.setInterval(() => {
      const analyser = radioAnalyserRef.current;
      let hasLiveSignal = false;

      if (radioCorsOkRef.current && analyser) {
        analyser.getByteFrequencyData(freqBuf);
        let energySum = 0;
        for (let i = 0; i < 64; i++) energySum += freqBuf[i];
        hasLiveSignal = energySum > 10;
      }

      const bands = new Array<number>(32);
      if (hasLiveSignal) {
        const minBin = 1;
        const maxBin = freqBuf.length - 1;
        for (let b = 0; b < 32; b++) {
          const t0 = b / 32;
          const t1 = (b + 1) / 32;
          const start = Math.floor(minBin * Math.pow(maxBin / minBin, t0));
          const end = Math.min(
            freqBuf.length,
            Math.max(start + 1, Math.ceil(minBin * Math.pow(maxBin / minBin, t1)))
          );
          let sum = 0;
          for (let bin = start; bin < end; bin++) {
            sum += freqBuf[bin] / 255;
          }
          const avg = sum / Math.max(1, end - start);
          const target = Math.min(1, avg * (1.15 + (b / 32) * 0.5));
          smoothed[b] = smoothed[b] * 0.5 + target * 0.5;
          bands[b] = smoothed[b];
        }
      } else {
        phase += 0.18;
        for (let i = 0; i < 32; i++) {
          const wave =
            0.34 +
            0.28 * Math.sin(phase * 1.15 + i * 0.35) +
            0.18 * Math.cos(phase * 1.9 - i * 0.22);
          bands[i] = Math.max(0.06, Math.min(0.95, wave * (1 - i * 0.014)));
        }
      }

      const bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4;
      spectrumRef.current = { bands, bass, isPlaying: true };
      setEqLevels([
        (bands[1] + bands[2] + bands[3]) / 3,
        (bands[6] + bands[8] + bands[10]) / 3,
        (bands[14] + bands[16] + bands[18]) / 3,
        (bands[22] + bands[25] + bands[28]) / 3,
      ]);
    }, 33);
    return () => window.clearInterval(id);
  }, [isRadioPlaying]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepRemainingSecs === null) return;
    const id = window.setInterval(() => {
      setSleepRemainingSecs((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          void api.pause();
          stopRadio();
          showToast("Sleep timer finished — playback paused");
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepRemainingSecs !== null, stopRadio, showToast]);

  const cycleSleepTimer = useCallback(() => {
    const steps = [null, 15 * 60, 30 * 60, 45 * 60, 60 * 60];
    setSleepRemainingSecs((curr) => {
      if (curr === null) {
        showToast("Sleep timer set for 15 minutes");
        return steps[1];
      }
      const nextStep = steps.find((s): s is number => s !== null && s > curr);
      if (nextStep === undefined) {
        showToast("Sleep timer turned off");
        return null;
      }
      showToast(`Sleep timer set for ${Math.round(nextStep / 60)} minutes`);
      return nextStep;
    });
  }, [showToast]);

  // Visible tracks for the current view
  const visibleTracks = useMemo(() => {
    let list: Track[] = [];
    if (activeView.type === "all") {
      list = library.tracks;
    } else if (activeView.type === "favorites") {
      list = library.tracks.filter((t) => Boolean(t.favorite));
    } else if (activeView.type === "recent") {
      list = library.tracks
        .filter((t) => Boolean(t.lastPlayedAt))
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0));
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

    if (activeView.type === "recent" || activeView.type === "playlist") {
      return list;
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
      stopRadio();
      handledEndedRef.current = false;
      try {
        await api.playTrack(trackId);
        const [st, updatedLib] = await Promise.all([
          api.getPlaybackState(),
          api.getLibrary(),
        ]);
        setPlayback(st);
        setLibrary(updatedLib);
      } catch (err) {
        showToast(`Playback error: ${String(err)}`);
      }
    },
    [showToast, stopRadio]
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
    if (isRadioPlaying) {
      stopRadio();
      return;
    }
    if (playback.isPlaying) {
      void api.pause().then(() => api.getPlaybackState().then(setPlayback));
    } else if (playback.isPaused && playback.currentTrackId) {
      void api.resume().then(() => api.getPlaybackState().then(setPlayback));
    } else if (queueTracks.length > 0) {
      void playTrackById(playback.currentTrackId ?? queueTracks[0].id);
    }
  }, [
    isRadioPlaying,
    stopRadio,
    playback.isPlaying,
    playback.isPaused,
    playback.currentTrackId,
    queueTracks,
    playTrackById,
  ]);

  // Listen to live Rust FFT spectrum frames (ignored while Internet Radio owns the spectrum)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<SpectrumData>("spectrum-frame", (event) => {
      if (isRadioPlayingRef.current) return;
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

  const handleReorderPlaylist = useCallback(
    async (playlistId: string, fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx) return;
      // Optimistic UI update so reordering feels instantaneous
      setLibrary((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const nextIds = [...pl.trackIds];
          const [moved] = nextIds.splice(fromIdx, 1);
          if (!moved) return pl;
          nextIds.splice(toIdx, 0, moved);
          return { ...pl, trackIds: nextIds };
        }),
      }));
      try {
        const updated = await api.reorderPlaylistTracks(playlistId, fromIdx, toIdx);
        setLibrary(updated);
      } catch (err) {
        showToast(`Reorder failed: ${String(err)}`);
      }
    },
    [showToast]
  );

  // Pointer-based drag-and-drop for playlist reordering (works cleanly alongside OS file drop)
  const activePlaylistId =
    activeView.type === "playlist" ? activeView.playlistId : null;
  const canDragReorder = Boolean(activePlaylistId && !search.trim());

  useEffect(() => {
    if (dragFromIdx === null || !activePlaylistId) return;

    const onPointerMove = (e: PointerEvent) => {
      if (dragGhostRef.current) {
        const y = e.clientY - dragStateRef.current.offsetY;
        dragGhostRef.current.style.transform = `translate3d(0, ${y}px, 0) scale(1.02)`;
      }

      const mids = dragStateRef.current.midpoints;
      if (mids.length === 0) return;
      let targetIdx = mids.length - 1;
      for (let i = 0; i < mids.length; i++) {
        if (e.clientY < mids[i]) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx !== dragStateRef.current.over) {
        dragStateRef.current.over = targetIdx;
        setDragOverIdx(targetIdx);
      }
    };

    const onPointerUp = () => {
      const { from, over } = dragStateRef.current;
      dragStateRef.current = { from: null, over: null, midpoints: [], offsetY: 24 };
      setDragFromIdx(null);
      setDragOverIdx(null);
      setDraggedTrack(null);
      document.body.style.cursor = "";
      if (from !== null && over !== null && from !== over) {
        void handleReorderPlaylist(activePlaylistId, from, over);
      }
    };

    document.body.style.cursor = "grabbing";
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [dragFromIdx, activePlaylistId, handleReorderPlaylist]);

  const handleVolumeChange = (vol: number) => {
    if (vol > 0) prevVolumeRef.current = vol;
    setPlayback((p) => ({ ...p, volume: vol }));
    if (radioAudioRef.current) {
      radioAudioRef.current.volume = vol;
    }
    if (radioFallbackRef.current) {
      radioFallbackRef.current.volume = vol;
    }
    void api.setVolume(vol);
  };

  const handleToggleFavorite = async (trackId: string) => {
    try {
      const updated = await api.toggleFavorite(trackId);
      setLibrary(updated);
    } catch (err) {
      showToast(`Error: ${String(err)}`);
    }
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
      : activeView.type === "favorites"
      ? "Favorite Tracks"
      : activeView.type === "recent"
      ? "Recently Played"
      : activeView.type === "visualizer"
      ? "Frutiger Aero Visualizer"
      : activeView.type === "lyrics"
      ? "Synced Aero Lyrics"
      : activeView.type === "equalizer"
      ? "10-Band Aero Equalizer"
      : activeView.type === "radio"
      ? "Internet Radio"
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
          <div className="jewel-art" style={{ width: 58, height: 58 }}>
            {isRadioPlaying && activeStation ? (
              <Radio size={26} color="#ffffff" strokeWidth={1.8} />
            ) : artworkUrl ? (
              <img src={artworkUrl} alt={currentTrack?.album ?? "Album cover"} />
            ) : (
              <Disc3 size={26} color="#ffffff" strokeWidth={1.7} />
            )}
          </div>
          <div className="now-meta" style={{ flex: 1 }}>
            <div
              className="now-title"
              title={
                isRadioPlaying && activeStation
                  ? activeStation.name
                  : currentTrack?.title ?? "VistaVibe Ready"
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
                : "Play a track"}
            </div>
          </div>

          <div className="mini-player-right">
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
                title={playback.isPlaying || isRadioPlaying ? "Pause" : "Play"}
                onClick={handleTogglePlay}
              >
                {playback.isPlaying || isRadioPlaying ? (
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

            <div className="mini-player-volume">
              <button
                type="button"
                className="mini-icon-btn"
                style={{ padding: "2px 4px" }}
                title={playback.volume === 0 ? "Unmute" : "Mute"}
                onClick={handleToggleMute}
              >
                {playback.volume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>
              <input
                type="range"
                className="aero-range"
                min={0}
                max={1}
                step={0.01}
                value={playback.volume}
                aria-label="Volume"
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                style={{
                  background: `linear-gradient(90deg, var(--accent) 0%, var(--accent-deep) ${
                    playback.volume * 100
                  }%, rgba(4, 24, 46, 0.52) ${playback.volume * 100}%)`,
                }}
              />
            </div>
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
          favoriteCount={library.tracks.filter((t) => Boolean(t.favorite)).length}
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
          isRadioPlaying={isRadioPlaying}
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
                    : activeView.type === "lyrics"
                    ? "Synchronized .lrc & embedded lyrics"
                    : activeView.type === "radio"
                    ? "Free Radio Browser streams & curated Aero stations"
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
                activeView.type !== "lyrics" &&
                activeView.type !== "radio" &&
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
                activeView.type === "artist") && (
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
            ) : activeView.type === "lyrics" ? (
              <AeroLyrics
                currentTrack={currentTrack}
                artworkUrl={artworkUrl}
                positionSecs={playback.positionSecs}
                onSeek={(secs) => {
                  setPlayback((p) => ({ ...p, positionSecs: secs }));
                  void api.seek(secs);
                }}
              />
            ) : activeView.type === "radio" ? (
              <AeroRadio
                activeStation={activeStation}
                isRadioPlaying={isRadioPlaying}
                onPlayStation={(st) => void playStation(st)}
                onStopRadio={stopRadio}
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
                    <th style={{ width: canDragReorder ? 60 : 40 }}>#</th>
                    <th>Track</th>
                    <th>Album</th>
                    <th style={{ width: 64 }}>Time</th>
                    <th style={{ width: 108, textAlign: "right" }}></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTracks.map((track, idx) => {
                    const isCurrent = playback.currentTrackId === track.id;
                    const isDragging = canDragReorder && dragFromIdx === idx;
                    let shiftY = 0;
                    if (
                      canDragReorder &&
                      dragFromIdx !== null &&
                      dragOverIdx !== null &&
                      draggedTrack
                    ) {
                      const step = draggedTrack.rowHeight + 4;
                      if (dragFromIdx < dragOverIdx && idx > dragFromIdx && idx <= dragOverIdx) {
                        shiftY = -step;
                      } else if (
                        dragFromIdx > dragOverIdx &&
                        idx >= dragOverIdx &&
                        idx < dragFromIdx
                      ) {
                        shiftY = step;
                      }
                    }

                    return (
                      <tr
                        key={track.id}
                        data-playlist-idx={canDragReorder ? idx : undefined}
                        className={`track-row ${isCurrent ? "playing" : ""} ${
                          isDragging ? "dragging-slot" : ""
                        } ${dragFromIdx !== null ? "reordering-active" : ""}`}
                        style={
                          shiftY !== 0
                            ? { transform: `translate3d(0, ${shiftY}px, 0)` }
                            : undefined
                        }
                        onDoubleClick={() => void playTrackById(track.id)}
                        onClick={() => {
                          if (dragFromIdx === null) void playTrackById(track.id);
                        }}
                      >
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            {canDragReorder && (
                              <span
                                className="drag-handle"
                                title="Drag to reorder"
                                onClick={(e) => e.stopPropagation()}
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const rowEl = e.currentTarget.closest("tr");
                                  if (!rowEl) return;
                                  const rect = rowEl.getBoundingClientRect();
                                  const allRows = Array.from(
                                    document.querySelectorAll<HTMLElement>(
                                      "tr[data-playlist-idx]"
                                    )
                                  );
                                  const midpoints = allRows.map((r) => {
                                    const b = r.getBoundingClientRect();
                                    return b.top + b.height / 2;
                                  });
                                  const offsetY = e.clientY - rect.top;
                                  dragStateRef.current = {
                                    from: idx,
                                    over: idx,
                                    midpoints,
                                    offsetY,
                                  };
                                  setDraggedTrack({
                                    track,
                                    width: rect.width,
                                    left: rect.left,
                                    offsetY,
                                    rowHeight: rect.height,
                                  });
                                  setDragFromIdx(idx);
                                  setDragOverIdx(idx);
                                  window.requestAnimationFrame(() => {
                                    if (dragGhostRef.current) {
                                      dragGhostRef.current.style.transform = `translate3d(0, ${rect.top}px, 0) scale(1.02)`;
                                    }
                                  });
                                }}
                              >
                                <GripVertical size={14} />
                              </span>
                            )}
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
                          </div>
                        </td>
                        <td className="track-title-cell">
                          <div className="track-primary-title" title={track.title}>
                            {track.title}
                          </div>
                          <div className="track-secondary-artist" title={track.artist}>
                            {track.artist}
                          </div>
                        </td>
                        <td className="track-sub-cell" title={track.album}>
                          {track.album}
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
                            title={track.favorite ? "Remove from Favorites" : "Add to Favorites"}
                            onClick={() => void handleToggleFavorite(track.id)}
                          >
                            <Heart
                              size={14}
                              color={track.favorite ? "#ff6b9d" : "currentColor"}
                              fill={track.favorite ? "#ff6b9d" : "none"}
                            />
                          </button>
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
                                <div className="playlist-popover">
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
        activeStation={activeStation}
        isRadioPlaying={isRadioPlaying}
        artworkUrl={artworkUrl}
        playback={playback}
        eqLevels={eqLevels}
        shuffle={shuffle}
        repeatMode={repeatMode}
        queueOpen={queueOpen}
        manualQueueCount={manualQueueIds.length}
        sleepRemainingSecs={sleepRemainingSecs}
        onCycleSleepTimer={cycleSleepTimer}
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

      {draggedTrack && (
        <div
          ref={dragGhostRef}
          className="drag-ghost-row"
          style={{
            left: draggedTrack.left,
            width: draggedTrack.width,
            height: draggedTrack.rowHeight,
          }}
        >
          <GripVertical size={14} style={{ opacity: 0.85, flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="track-primary-title">{draggedTrack.track.title}</div>
            <div className="track-secondary-artist">{draggedTrack.track.artist}</div>
          </div>
          <div className="track-sub-cell" style={{ opacity: 0.8, fontSize: 12.5 }}>
            {draggedTrack.track.album}
          </div>
          <div style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums", opacity: 0.85 }}>
            {formatDuration(draggedTrack.track.durationSecs)}
          </div>
        </div>
      )}

      {toast && <div className="aero-toast">{toast}</div>}
    </div>
  );
}
export default App;
