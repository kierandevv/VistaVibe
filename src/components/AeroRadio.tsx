import { useState } from "react";
import { Pause, Play, Radio, Search } from "lucide-react";
import type { RadioStation } from "../types";

interface AeroRadioProps {
  activeStation: RadioStation | null;
  isRadioPlaying: boolean;
  onPlayStation: (station: RadioStation) => void;
  onStopRadio: () => void;
}

const CURATED_STATIONS: RadioStation[] = [
  {
    id: "somafm-groovesalad",
    name: "SomaFM — Groove Salad",
    url: "https://ice2.somafm.com/groovesalad-128-mp3",
    tags: "ambient, downtempo, chillout, aero",
    country: "US",
    bitrate: 128,
  },
  {
    id: "somafm-vaporwaves",
    name: "SomaFM — Vaporwaves",
    url: "https://ice2.somafm.com/vaporwaves-128-mp3",
    tags: "vaporwave, frutiger aero, chill, retro",
    country: "US",
    bitrate: 128,
  },
  {
    id: "somafm-dronezone",
    name: "SomaFM — Drone Zone",
    url: "https://ice2.somafm.com/dronezone-128-mp3",
    tags: "atmospheric, ambient, space",
    country: "US",
    bitrate: 128,
  },
  {
    id: "somafm-lush",
    name: "SomaFM — Lush",
    url: "https://ice2.somafm.com/lush-128-mp3",
    tags: "electronica, mellow, vocals, 2000s",
    country: "US",
    bitrate: 128,
  },
  {
    id: "somafm-spacestation",
    name: "SomaFM — Space Station Soma",
    url: "https://ice2.somafm.com/spacestation-128-mp3",
    tags: "ambient, electronic, mid-tempo",
    country: "US",
    bitrate: 128,
  },
  {
    id: "nightride-fm",
    name: "Nightride FM",
    url: "https://stream.nightride.fm/nightride.m4a",
    tags: "synthwave, electronic, retrowave",
    country: "DE",
    bitrate: 192,
  },
];

const QUICK_TAGS = ["ambient", "lofi", "synthwave", "chillout", "trance", "jazz"];

interface RadioBrowserResult {
  stationuuid: string;
  name: string;
  url_resolved: string;
  tags: string;
  countrycode: string;
  bitrate: number;
}

export function AeroRadio({
  activeStation,
  isRadioPlaying,
  onPlayStation,
  onStopRadio,
}: AeroRadioProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RadioStation[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = async (term: string, byTag = false) => {
    const trimmed = term.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const param = byTag
        ? `tag=${encodeURIComponent(trimmed)}`
        : `name=${encodeURIComponent(trimmed)}`;
      const res = await fetch(
        `https://de1.api.radio-browser.info/json/stations/search?${param}&limit=24&hidebroken=true&order=clickcount&reverse=true`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as RadioBrowserResult[];
      const mapped: RadioStation[] = data
        .filter((s) => s.url_resolved && s.name)
        .map((s) => ({
          id: s.stationuuid,
          name: s.name.trim(),
          url: s.url_resolved,
          tags: s.tags || "internet radio",
          country: s.countrycode || undefined,
          bitrate: s.bitrate || undefined,
        }));
      setResults(mapped);
    } catch (err) {
      setSearchError(`Could not reach Radio Browser: ${String(err)}`);
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, false);
  };

  const displayed = results.length > 0 ? results : CURATED_STATIONS;

  return (
    <div className="radio-layout">
      <div className="radio-search-bar">
        <form className="radio-form" onSubmit={handleSubmit}>
          <div className="search-wrap" style={{ width: 290 }}>
            <Search size={14} />
            <input
              type="text"
              className="aero-input"
              placeholder="Search Radio Browser stations..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="submit" className="aero-btn" disabled={searching}>
            <Radio size={14} />
            <span>{searching ? "Searching..." : "Search"}</span>
          </button>
          {results.length > 0 && (
            <button
              type="button"
              className="aero-btn subtle"
              onClick={() => {
                setResults([]);
                setQuery("");
              }}
            >
              Curated Picks
            </button>
          )}
        </form>

        <div className="radio-tags">
          {QUICK_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              className="aero-btn subtle"
              style={{ padding: "5px 10px", fontSize: 11.5 }}
              onClick={() => {
                setQuery(tag);
                void runSearch(tag, true);
              }}
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      {searchError && (
        <div style={{ fontSize: 12.5, color: "#ffd2d2", marginBottom: 10 }}>
          {searchError}
        </div>
      )}

      <div className="sidebar-section-title" style={{ paddingLeft: 0, marginBottom: 10 }}>
        {results.length > 0
          ? `Search Results (${results.length})`
          : "Curated Frutiger Aero & Chill Stations"}
      </div>

      <div className="radio-grid">
        {displayed.map((station) => {
          const isCurrent = activeStation?.id === station.id && isRadioPlaying;
          return (
            <div
              key={station.id}
              className={`radio-card ${isCurrent ? "active" : ""}`}
              onClick={() => (isCurrent ? onStopRadio() : onPlayStation(station))}
            >
              <div className="radio-card-icon">
                {isCurrent ? (
                  <Pause size={17} fill="#ffffff" color="#ffffff" />
                ) : (
                  <Play size={17} fill="#ffffff" color="#ffffff" style={{ marginLeft: 2 }} />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="aero-card-title" title={station.name}>
                  {station.name}
                </div>
                <div className="aero-card-sub" title={station.tags}>
                  {station.tags}
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  {station.country && (
                    <span className="format-badge">{station.country}</span>
                  )}
                  {station.bitrate ? (
                    <span className="format-badge">{station.bitrate} kbps</span>
                  ) : null}
                  {isCurrent && (
                    <span
                      className="format-badge"
                      style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
                    >
                      LIVE
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
