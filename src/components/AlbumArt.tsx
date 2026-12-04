import { useEffect, useRef, useState } from "react";
import { Disc3 } from "lucide-react";
import { api } from "../api";

// Shared in-memory cache so cover art is only fetched from Rust once per path
const artworkCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

function loadArtwork(path: string): Promise<string | null> {
  if (artworkCache.has(path)) {
    return Promise.resolve(artworkCache.get(path) ?? null);
  }
  const existing = inflight.get(path);
  if (existing) return existing;

  const p = api
    .getTrackArtwork(path)
    .then((url) => {
      artworkCache.set(path, url);
      inflight.delete(path);
      return url;
    })
    .catch(() => {
      artworkCache.set(path, null);
      inflight.delete(path);
      return null;
    });

  inflight.set(path, p);
  return p;
}

interface AlbumArtProps {
  trackPath: string | null;
  hasArtwork: boolean;
  alt: string;
  iconSize?: number;
  className?: string;
}

export function AlbumArt({
  trackPath,
  hasArtwork,
  alt,
  iconSize = 44,
  className = "aero-card-art",
}: AlbumArtProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(() =>
    trackPath && artworkCache.has(trackPath) ? artworkCache.get(trackPath) ?? null : null
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "120px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !trackPath || !hasArtwork) {
      if (!hasArtwork) setUrl(null);
      return;
    }
    if (artworkCache.has(trackPath)) {
      setUrl(artworkCache.get(trackPath) ?? null);
      return;
    }
    let cancelled = false;
    void loadArtwork(trackPath).then((res) => {
      if (!cancelled) setUrl(res);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, trackPath, hasArtwork]);

  return (
    <div ref={containerRef} className={className}>
      {url ? (
        <img src={url} alt={alt} loading="lazy" />
      ) : (
        <Disc3 size={iconSize} color="#ffffff" strokeWidth={1.5} />
      )}
    </div>
  );
}
