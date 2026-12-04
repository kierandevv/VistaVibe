import { useEffect, useRef, useState } from "react";
import { BarChart3, Disc3, Sparkles, Waves } from "lucide-react";
import type { AeroTheme, SpectrumData, Track, VisualizerMode } from "../types";

interface AeroVisualizerProps {
  spectrumRef: React.MutableRefObject<SpectrumData>;
  theme: AeroTheme;
  currentTrack: Track | null;
  artworkUrl: string | null;
}

interface BubbleParticle {
  x: number;
  y: number;
  radius: number;
  vy: number;
  wobblePhase: number;
  wobbleSpeed: number;
  alpha: number;
  hueShift: number;
}

const THEME_PALETTES: Record<
  AeroTheme,
  {
    primary: string;
    secondary: string;
    highlight: string;
    glow: string;
    ray: string;
  }
> = {
  aurora: {
    primary: "rgba(59, 232, 255, 0.85)",
    secondary: "rgba(52, 245, 185, 0.78)",
    highlight: "rgba(235, 253, 255, 0.95)",
    glow: "rgba(59, 232, 255, 0.55)",
    ray: "rgba(180, 250, 255, 0.14)",
  },
  meadow: {
    primary: "rgba(116, 255, 140, 0.86)",
    secondary: "rgba(80, 218, 255, 0.8)",
    highlight: "rgba(246, 255, 235, 0.95)",
    glow: "rgba(123, 255, 137, 0.55)",
    ray: "rgba(230, 255, 210, 0.16)",
  },
  aqua: {
    primary: "rgba(62, 248, 255, 0.88)",
    secondary: "rgba(0, 178, 235, 0.82)",
    highlight: "rgba(230, 255, 255, 0.95)",
    glow: "rgba(77, 252, 255, 0.6)",
    ray: "rgba(165, 250, 255, 0.15)",
  },
  midnight: {
    primary: "rgba(69, 208, 255, 0.86)",
    secondary: "rgba(64, 240, 200, 0.75)",
    highlight: "rgba(215, 242, 255, 0.94)",
    glow: "rgba(69, 208, 255, 0.52)",
    ray: "rgba(120, 210, 255, 0.11)",
  },
};

export function AeroVisualizer({
  spectrumRef,
  theme,
  currentTrack,
  artworkUrl,
}: AeroVisualizerProps) {
  const [mode, setMode] = useState<VisualizerMode>("aurora");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<VisualizerMode>(mode);
  const themeRef = useRef<AeroTheme>(theme);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const displayBands = new Float32Array(32);
    const peaks = new Float32Array(32);
    const bubbles: BubbleParticle[] = [];
    let smoothBass = 0;
    let prevBass = 0;
    let rafId = 0;
    let time = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const spawnBubble = (w: number, h: number, energy: number) => {
      if (bubbles.length > 65) return;
      bubbles.push({
        x: Math.random() * w,
        y: h + 20 + Math.random() * 40,
        radius: 8 + Math.random() * 24 + energy * 18,
        vy: 0.7 + Math.random() * 1.4 + energy * 2.2,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.02 + Math.random() * 0.03,
        alpha: 0.45 + Math.random() * 0.4,
        hueShift: Math.random(),
      });
    };

    const drawLiquidAurora = (w: number, h: number, palette: (typeof THEME_PALETTES)[AeroTheme]) => {
      // Soft central bass-reactive glass orb glow
      const glowRadius = Math.min(w, h) * (0.26 + smoothBass * 0.16);
      const orbGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.52,
        10,
        w * 0.5,
        h * 0.52,
        glowRadius
      );
      orbGrad.addColorStop(0, palette.highlight.replace("0.95", "0.35"));
      orbGrad.addColorStop(0.45, palette.glow.replace("0.55", "0.22"));
      orbGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = orbGrad;
      ctx.fillRect(0, 0, w, h);

      // Three layered translucent Frutiger Aero aurora waves
      const layers = [
        { amp: 0.34, yBase: 0.62, speed: 0.9, phase: 0, colorTop: palette.primary, colorBot: "rgba(0, 120, 200, 0.04)" },
        { amp: 0.28, yBase: 0.68, speed: 1.35, phase: 1.8, colorTop: palette.secondary, colorBot: "rgba(10, 180, 140, 0.03)" },
        { amp: 0.22, yBase: 0.74, speed: 1.8, phase: 3.4, colorTop: palette.highlight, colorBot: "rgba(255, 255, 255, 0.02)" },
      ];

      for (const layer of layers) {
        const pts: { x: number; y: number }[] = [];
        const count = 32;
        for (let i = 0; i < count; i++) {
          const x = (i / (count - 1)) * w;
          const band = displayBands[i];
          const idleWave = Math.sin(time * layer.speed + i * 0.34 + layer.phase) * (8 + smoothBass * 14);
          const audioLift = band * h * layer.amp;
          const y = h * layer.yBase - audioLift + idleWave;
          pts.push({ x, y });
        }

        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(pts[0].x, pts[0].y);
        for (let i = 0; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) * 0.5;
          const midY = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        ctx.lineTo(w, pts[pts.length - 1].y);
        ctx.lineTo(w, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, h * 0.2, 0, h);
        grad.addColorStop(0, layer.colorTop);
        grad.addColorStop(1, layer.colorBot);
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp glossy specular crest line
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 0; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) * 0.5;
          const midY = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };

    const drawAquaSpectrum = (w: number, h: number, palette: (typeof THEME_PALETTES)[AeroTheme]) => {
      const padX = 28;
      const usableW = Math.max(100, w - padX * 2);
      const count = 32;
      const gap = 6;
      const barW = Math.max(6, (usableW - gap * (count - 1)) / count);
      const baselineY = h * 0.76;
      const maxBarH = h * 0.54;

      // Subtle glossy reflection horizon line
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, baselineY + 1);
      ctx.lineTo(w - padX, baselineY + 1);
      ctx.stroke();

      for (let i = 0; i < count; i++) {
        const val = displayBands[i];
        const barH = Math.max(6, val * maxBarH);
        const x = padX + i * (barW + gap);
        const y = baselineY - barH;
        const r = Math.min(6, barW * 0.45);

        // Main crystal bar
        const grad = ctx.createLinearGradient(x, y, x, baselineY);
        grad.addColorStop(0, palette.highlight);
        grad.addColorStop(0.28, palette.primary);
        grad.addColorStop(1, palette.secondary);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [r, r, 2, 2]);
        ctx.fill();

        // Top glossy specular highlight on left half of each bar
        ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
        ctx.beginPath();
        ctx.roundRect(x + 1.5, y + 1.5, Math.max(2, barW * 0.4), Math.max(3, barH - 3), [r, 2, 2, 2]);
        ctx.fill();

        // Mirror reflection underneath
        const reflH = barH * 0.32;
        const reflGrad = ctx.createLinearGradient(x, baselineY + 2, x, baselineY + 2 + reflH);
        reflGrad.addColorStop(0, "rgba(255, 255, 255, 0.24)");
        reflGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = reflGrad;
        ctx.beginPath();
        ctx.roundRect(x, baselineY + 3, barW, reflH, [2, 2, r, r]);
        ctx.fill();

        // Floating crystal peak cap
        const peakY = baselineY - Math.max(10, peaks[i] * maxBarH) - 6;
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.beginPath();
        ctx.roundRect(x, peakY, barW, 3.5, 2);
        ctx.fill();
      }
    };

    const drawBubbleReef = (w: number, h: number, palette: (typeof THEME_PALETTES)[AeroTheme]) => {
      // Sunlit underwater light shafts
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const rx = w * (0.12 + i * 0.2) + Math.sin(time * 0.4 + i) * 24;
        const rayGrad = ctx.createLinearGradient(rx, 0, rx + 70, h * 0.85);
        rayGrad.addColorStop(0, palette.ray);
        rayGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx - 26, 0);
        ctx.lineTo(rx + 26, 0);
        ctx.lineTo(rx + 110, h);
        ctx.lineTo(rx - 40, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Spawn bubbles continuously + burst on bass hits
      const bassDelta = smoothBass - prevBass;
      if (Math.random() < 0.08 + smoothBass * 0.35) {
        spawnBubble(w, h, smoothBass);
      }
      if (bassDelta > 0.06 && smoothBass > 0.28) {
        spawnBubble(w, h, smoothBass);
        spawnBubble(w, h, smoothBass);
      }

      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.y -= b.vy * (1 + smoothBass * 1.4);
        b.wobblePhase += b.wobbleSpeed;
        const bx = b.x + Math.sin(b.wobblePhase) * 14;
        const rad = b.radius * (1 + smoothBass * 0.16);

        if (b.y + rad < -20) {
          bubbles.splice(i, 1);
          continue;
        }

        const grad = ctx.createRadialGradient(
          bx - rad * 0.32,
          b.y - rad * 0.32,
          rad * 0.08,
          bx,
          b.y,
          rad
        );
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.88 * b.alpha})`);
        grad.addColorStop(0.28, `rgba(200, 250, 255, ${0.26 * b.alpha})`);
        grad.addColorStop(0.75, `rgba(60, 220, 255, ${0.14 * b.alpha})`);
        grad.addColorStop(1, `rgba(255, 255, 255, ${0.55 * b.alpha})`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, b.y, rad, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * b.alpha})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Tiny glossy crescent specular highlight
        ctx.fillStyle = `rgba(255, 255, 255, ${0.78 * b.alpha})`;
        ctx.beginPath();
        ctx.ellipse(
          bx - rad * 0.3,
          b.y - rad * 0.32,
          rad * 0.24,
          rad * 0.12,
          -Math.PI / 4,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    };

    const render = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : canvas.width;
      const h = parent ? parent.clientHeight : canvas.height;
      time += 0.016;

      const latest = spectrumRef.current;
      prevBass = smoothBass;
      smoothBass += (latest.bass - smoothBass) * 0.22;

      for (let i = 0; i < 32; i++) {
        const target = latest.bands[i] ?? 0;
        displayBands[i] += (target - displayBands[i]) * 0.28;
        if (displayBands[i] > peaks[i]) {
          peaks[i] = displayBands[i];
        } else {
          peaks[i] = Math.max(0, peaks[i] - 0.008);
        }
      }

      ctx.clearRect(0, 0, w, h);
      const palette = THEME_PALETTES[themeRef.current];

      if (modeRef.current === "aurora") {
        drawLiquidAurora(w, h, palette);
      } else if (modeRef.current === "spectrum") {
        drawAquaSpectrum(w, h, palette);
      } else {
        drawBubbleReef(w, h, palette);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [spectrumRef]);

  return (
    <div className="visualizer-stage">
      <canvas ref={canvasRef} className="visualizer-canvas" />

      <div className="visualizer-hud-top">
        <div className="viz-mode-pills">
          <button
            type="button"
            className={`aero-btn ${mode === "aurora" ? "" : "subtle"}`}
            onClick={() => setMode("aurora")}
          >
            <Waves size={14} />
            <span>Liquid Aurora</span>
          </button>
          <button
            type="button"
            className={`aero-btn ${mode === "spectrum" ? "" : "subtle"}`}
            onClick={() => setMode("spectrum")}
          >
            <BarChart3 size={14} />
            <span>Aqua Spectrum</span>
          </button>
          <button
            type="button"
            className={`aero-btn ${mode === "bubbles" ? "" : "subtle"}`}
            onClick={() => setMode("bubbles")}
          >
            <Sparkles size={14} />
            <span>Bubble Reef</span>
          </button>
        </div>
      </div>

      <div className="visualizer-now-card">
        <div className="viz-art">
          {artworkUrl ? (
            <img src={artworkUrl} alt={currentTrack?.album ?? "Album art"} />
          ) : (
            <Disc3 size={34} color="#ffffff" strokeWidth={1.6} />
          )}
        </div>
        <div className="viz-meta">
          <div className="viz-title">
            {currentTrack ? currentTrack.title : "Play a track to awaken the visualizer"}
          </div>
          <div className="viz-sub">
            {currentTrack
              ? `${currentTrack.artist} • ${currentTrack.album}`
              : "Real-time Rust FFT audio spectrum"}
          </div>
        </div>
      </div>
    </div>
  );
}
