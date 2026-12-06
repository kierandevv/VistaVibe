import { useEffect, useRef, useState } from "react";
import { BarChart3, Disc3, RefreshCw, Waves } from "lucide-react";
import type { AeroTheme, SpectrumData, Track, VisualizerMode } from "../types";

function ThreeBubblesIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="14" r="5" />
      <circle cx="17.5" cy="8.5" r="3.2" />
      <circle cx="16.5" cy="17.5" r="2.2" />
    </svg>
  );
}

const MODE_ORDER: VisualizerMode[] = ["aurora", "spectrum", "bubbles"];

interface AeroVisualizerProps {
  spectrumRef: React.MutableRefObject<SpectrumData>;
  theme: AeroTheme;
  currentTrack: Track | null;
  artworkUrl: string | null;
}

interface BubbleParticle {
  x: number;
  y: number;
  vx: number;
  radius: number;
  vy: number;
  wobblePhase: number;
  wobbleSpeed: number;
  alpha: number;
  hueShift: number;
}

interface RippleRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
}

interface Droplet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
}

interface Sparkle {
  x: number;
  y: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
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
  sky: {
    primary: "rgba(22, 168, 255, 0.88)",
    secondary: "rgba(38, 224, 146, 0.84)",
    highlight: "rgba(255, 255, 255, 0.96)",
    glow: "rgba(28, 174, 255, 0.58)",
    ray: "rgba(255, 255, 255, 0.24)",
  },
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
  const [autoPhase, setAutoPhase] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<VisualizerMode>(mode);
  const prevModeRef = useRef<VisualizerMode | null>(null);
  const fadeRef = useRef<number>(1);
  const themeRef = useRef<AeroTheme>(theme);

  const transitionToMode = (next: VisualizerMode) => {
    if (next === modeRef.current) return;
    prevModeRef.current = modeRef.current;
    modeRef.current = next;
    fadeRef.current = 0;
    setMode(next);
  };

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  // Automatically phase through Liquid Aurora -> Aqua Spectrum -> Bubble Reef while playing
  useEffect(() => {
    if (!autoPhase) return;
    const id = window.setInterval(() => {
      if (!spectrumRef.current.isPlaying) return;
      const idx = MODE_ORDER.indexOf(modeRef.current);
      const next = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
      transitionToMode(next);
    }, 16000);
    return () => window.clearInterval(id);
  }, [autoPhase, spectrumRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const displayBands = new Float32Array(32);
    const peaks = new Float32Array(32);
    const bubbles: BubbleParticle[] = [];
    const ripples: RippleRing[] = [];
    const droplets: Droplet[] = [];
    const sparkles: Sparkle[] = [];
    const pointer = { x: -9999, y: -9999, active: false };
    let smoothBass = 0;
    let prevBass = 0;
    let smoothTreble = 0;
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

    const spawnBubble = (w: number, h: number, energy: number, customX?: number, customY?: number) => {
      if (bubbles.length > 78) return;
      bubbles.push({
        x: customX ?? Math.random() * w,
        y: customY ?? h + 20 + Math.random() * 40,
        vx: (Math.random() - 0.5) * 0.4,
        radius: 9 + Math.random() * 24 + energy * 18,
        vy: 0.75 + Math.random() * 1.45 + energy * 2.2,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.02 + Math.random() * 0.032,
        alpha: 0.5 + Math.random() * 0.4,
        hueShift: Math.random(),
      });
    };

    const popBubbleAt = (x: number, y: number, radius: number) => {
      ripples.push({
        x,
        y,
        radius: radius * 0.7,
        maxRadius: radius * 2.6 + 24,
        alpha: 0.85,
        lineWidth: 2.2,
      });
      const count = Math.min(10, Math.max(5, Math.round(radius / 4)));
      for (let k = 0; k < count; k++) {
        const angle = (Math.PI * 2 * k) / count + (Math.random() - 0.5) * 0.4;
        const speed = 1.4 + Math.random() * 2.8;
        droplets.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.5,
          radius: 1.8 + Math.random() * 2.4,
          alpha: 0.9,
        });
      }
    };

    const spawnSparkle = (w: number, h: number) => {
      if (sparkles.length > 48) return;
      sparkles.push({
        x: Math.random() * w,
        y: Math.random() * h * 0.82,
        size: 3 + Math.random() * 6,
        alpha: 0.9,
        life: 0,
        maxLife: 28 + Math.random() * 34,
      });
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    const handleClick = (e: MouseEvent) => {
      if (modeRef.current !== "bubbles") return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      let poppedAny = false;

      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        const bx = b.x + Math.sin(b.wobblePhase) * 14;
        const dist = Math.hypot(bx - cx, b.y - cy);
        if (dist <= b.radius + 36) {
          popBubbleAt(bx, b.y, b.radius);
          bubbles.splice(i, 1);
          poppedAny = true;
        }
      }

      if (!poppedAny) {
        ripples.push({
          x: cx,
          y: cy,
          radius: 8,
          maxRadius: 68,
          alpha: 0.72,
          lineWidth: 2,
        });
        spawnBubble(rect.width, rect.height, Math.max(0.3, smoothBass), cx, cy);
      }
    };

    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerleave", handlePointerLeave);
    canvas.addEventListener("click", handleClick);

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
      // Soft shimmering water surface band at top
      const surfaceGrad = ctx.createLinearGradient(0, 0, 0, 68);
      surfaceGrad.addColorStop(0, "rgba(255, 255, 255, 0.24)");
      surfaceGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = surfaceGrad;
      ctx.fillRect(0, 0, w, 68);

      // Sunlit underwater light shafts (brighten gently with treble)
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const rx = w * (0.12 + i * 0.2) + Math.sin(time * 0.45 + i) * 26;
        const rayGrad = ctx.createLinearGradient(rx, 0, rx + 70, h * 0.88);
        rayGrad.addColorStop(0, palette.ray);
        rayGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx - 28, 0);
        ctx.lineTo(rx + 28, 0);
        ctx.lineTo(rx + 118, h);
        ctx.lineTo(rx - 44, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Spawn bubbles continuously + beat bursts + bass-drop shockwaves
      const bassDelta = smoothBass - prevBass;
      if (Math.random() < 0.09 + smoothBass * 0.38) {
        spawnBubble(w, h, smoothBass);
      }
      if (bassDelta > 0.055 && smoothBass > 0.26) {
        spawnBubble(w, h, smoothBass);
        spawnBubble(w, h, smoothBass);
      }
      if (bassDelta > 0.095 && smoothBass > 0.36) {
        // Big bass drop: caustic shockwave + pop a large bubble near top
        ripples.push({
          x: w * 0.5,
          y: h * 0.52,
          radius: 26,
          maxRadius: Math.min(w, h) * 0.52,
          alpha: 0.55,
          lineWidth: 2.8,
        });
        const popIdx = bubbles.findIndex((b) => b.radius > 24 && b.y < h * 0.55);
        if (popIdx !== -1) {
          const popped = bubbles[popIdx];
          const px = popped.x + Math.sin(popped.wobblePhase) * 14;
          popBubbleAt(px, popped.y, popped.radius);
          bubbles.splice(popIdx, 1);
        }
      }

      // Treble-driven 4-point Frutiger Aero sparkles
      if (smoothTreble > 0.14 && Math.random() < 0.15 + smoothTreble * 0.65) {
        spawnSparkle(w, h);
      }
      for (let i = sparkles.length - 1; i >= 0; i--) {
        const s = sparkles[i];
        s.life += 1;
        if (s.life >= s.maxLife) {
          sparkles.splice(i, 1);
          continue;
        }
        const progress = s.life / s.maxLife;
        const twinkle = Math.sin(progress * Math.PI);
        const sz = s.size * (0.6 + twinkle * 0.7);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * twinkle})`;
        ctx.beginPath();
        ctx.moveTo(0, -sz);
        ctx.quadraticCurveTo(sz * 0.18, -sz * 0.18, sz, 0);
        ctx.quadraticCurveTo(sz * 0.18, sz * 0.18, 0, sz);
        ctx.quadraticCurveTo(-sz * 0.18, sz * 0.18, -sz, 0);
        ctx.quadraticCurveTo(-sz * 0.18, -sz * 0.18, 0, -sz);
        ctx.fill();
        ctx.restore();
      }

      // Update & draw bubbles with mouse current deflection + iridescent gloss
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.y -= b.vy * (1 + smoothBass * 1.45);
        b.x += b.vx;
        b.vx *= 0.96;
        b.wobblePhase += b.wobbleSpeed;
        const bx = b.x + Math.sin(b.wobblePhase) * 14;
        const rad = b.radius * (1 + smoothBass * 0.18);

        // Gentle mouse water-current push
        if (pointer.active) {
          const dx = bx - pointer.x;
          const dy = b.y - pointer.y;
          const dist = Math.hypot(dx, dy);
          const influence = rad + 72;
          if (dist > 1 && dist < influence) {
            const push = ((influence - dist) / influence) * 1.6;
            b.vx += (dx / dist) * push * 0.35;
            b.y += (dy / dist) * push * 0.35;
          }
        }

        if (b.y + rad < -24) {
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
        const tintColor =
          b.hueShift > 0.5
            ? `rgba(80, 255, 215, ${0.2 * b.alpha})`
            : `rgba(70, 215, 255, ${0.2 * b.alpha})`;
        grad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * b.alpha})`);
        grad.addColorStop(0.26, `rgba(215, 252, 255, ${0.28 * b.alpha})`);
        grad.addColorStop(0.72, tintColor);
        grad.addColorStop(1, `rgba(255, 255, 255, ${0.62 * b.alpha})`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, b.y, rad, 0, Math.PI * 2);
        ctx.fill();

        // Crisp iridescent rim
        ctx.strokeStyle =
          b.hueShift > 0.5
            ? `rgba(175, 255, 235, ${0.68 * b.alpha})`
            : `rgba(210, 248, 255, ${0.68 * b.alpha})`;
        ctx.lineWidth = 1.35;
        ctx.stroke();

        // Glossy crescent specular highlight
        ctx.fillStyle = `rgba(255, 255, 255, ${0.84 * b.alpha})`;
        ctx.beginPath();
        ctx.ellipse(
          bx - rad * 0.3,
          b.y - rad * 0.32,
          rad * 0.25,
          rad * 0.12,
          -Math.PI / 4,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // Tiny secondary lower-right bounce highlight
        ctx.fillStyle = `rgba(190, 255, 245, ${0.45 * b.alpha})`;
        ctx.beginPath();
        ctx.arc(bx + rad * 0.32, b.y + rad * 0.34, Math.max(1.5, rad * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }

      // Expanding glossy water ripple rings
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        r.radius += (r.maxRadius - r.radius) * 0.12 + 1.1;
        r.alpha *= 0.92;
        if (r.alpha < 0.02 || r.radius >= r.maxRadius) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(225, 252, 255, ${r.alpha})`;
        ctx.lineWidth = r.lineWidth;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Popped bubble droplet spray
      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i];
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.05;
        d.alpha *= 0.93;
        if (d.alpha < 0.03) {
          droplets.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(235, 254, 255, ${d.alpha})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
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

      let trebleSum = 0;
      for (let i = 20; i < 32; i++) {
        trebleSum += latest.bands[i] ?? 0;
      }
      smoothTreble += (trebleSum / 12 - smoothTreble) * 0.25;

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

      const drawMode = (m: VisualizerMode) => {
        if (m === "aurora") {
          drawLiquidAurora(w, h, palette);
        } else if (m === "spectrum") {
          drawAquaSpectrum(w, h, palette);
        } else {
          drawBubbleReef(w, h, palette);
        }
      };

      if (fadeRef.current < 1 && prevModeRef.current) {
        // Smooth ~2.2s cubic ease-in-out cross-fade with gentle zoom bloom + Aero light-curtain sweep
        fadeRef.current = Math.min(1, fadeRef.current + 0.008);
        const t = fadeRef.current;
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

        // Outgoing visualizer gently expands & dissolves
        ctx.save();
        ctx.globalAlpha = 1 - eased;
        const outScale = 1 + eased * 0.04;
        ctx.translate(w * 0.5, h * 0.5);
        ctx.scale(outScale, outScale);
        ctx.translate(-w * 0.5, -h * 0.5);
        drawMode(prevModeRef.current);
        ctx.restore();

        // Incoming visualizer softly blooms into place
        ctx.save();
        ctx.globalAlpha = eased;
        const inScale = 0.96 + eased * 0.04;
        ctx.translate(w * 0.5, h * 0.5);
        ctx.scale(inScale, inScale);
        ctx.translate(-w * 0.5, -h * 0.5);
        drawMode(modeRef.current);
        ctx.restore();

        // Sweeping iridescent Frutiger Aero liquid light curtain
        const sweepBell = Math.sin(t * Math.PI);
        const sweepX = -w * 0.25 + t * (w * 1.5);
        ctx.save();
        const curtainGrad = ctx.createLinearGradient(sweepX - 110, 0, sweepX + 110, 0);
        curtainGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
        curtainGrad.addColorStop(0.35, `rgba(120, 240, 255, ${0.22 * sweepBell})`);
        curtainGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.42 * sweepBell})`);
        curtainGrad.addColorStop(0.65, `rgba(110, 255, 210, ${0.22 * sweepBell})`);
        curtainGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = curtainGrad;
        ctx.fillRect(sweepX - 110, 0, 220, h);

        // Shimmering 4-point glints riding the wave crest
        for (let g = 0; g < 5; g++) {
          const gy = h * (0.18 + g * 0.16) + Math.sin(t * 8 + g * 1.7) * 18;
          const gx = sweepX + Math.cos(t * 6 + g * 2.1) * 28;
          const sz = (5 + (g % 3) * 3) * sweepBell;
          ctx.save();
          ctx.translate(gx, gy);
          ctx.fillStyle = `rgba(255, 255, 255, ${0.88 * sweepBell})`;
          ctx.beginPath();
          ctx.moveTo(0, -sz);
          ctx.quadraticCurveTo(sz * 0.18, -sz * 0.18, sz, 0);
          ctx.quadraticCurveTo(sz * 0.18, sz * 0.18, 0, sz);
          ctx.quadraticCurveTo(-sz * 0.18, sz * 0.18, -sz, 0);
          ctx.quadraticCurveTo(-sz * 0.18, -sz * 0.18, 0, -sz);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        if (fadeRef.current >= 1) {
          prevModeRef.current = null;
        }
      } else {
        drawMode(modeRef.current);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("click", handleClick);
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
            className={`aero-btn viz-mode-pill ${mode === "aurora" ? "viz-active" : "subtle"} ${
              mode === "aurora" && autoPhase ? "viz-phasing" : ""
            }`}
            onClick={() => {
              setAutoPhase(false);
              transitionToMode("aurora");
            }}
          >
            <Waves size={14} />
            <span>Liquid Aurora</span>
          </button>
          <button
            type="button"
            className={`aero-btn viz-mode-pill ${mode === "spectrum" ? "viz-active" : "subtle"} ${
              mode === "spectrum" && autoPhase ? "viz-phasing" : ""
            }`}
            onClick={() => {
              setAutoPhase(false);
              transitionToMode("spectrum");
            }}
          >
            <BarChart3 size={14} />
            <span>Aqua Spectrum</span>
          </button>
          <button
            type="button"
            className={`aero-btn viz-mode-pill ${mode === "bubbles" ? "viz-active" : "subtle"} ${
              mode === "bubbles" && autoPhase ? "viz-phasing" : ""
            }`}
            onClick={() => {
              setAutoPhase(false);
              transitionToMode("bubbles");
            }}
          >
            <ThreeBubblesIcon size={15} />
            <span>Bubble Reef</span>
          </button>
        </div>

        <button
          type="button"
          className={`aero-btn viz-autophase-btn ${autoPhase ? "" : "subtle"}`}
          title={
            autoPhase
              ? "Auto Phase: On (dynamically phases between modes)"
              : "Auto Phase: Off (click to cycle automatically)"
          }
          onClick={() => setAutoPhase((v) => !v)}
        >
          <RefreshCw size={11} />
          <span>Auto Phase: {autoPhase ? "On" : "Off"}</span>
        </button>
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
