import { Power, RotateCcw, Sliders } from "lucide-react";
import type { EqSettings } from "../types";

interface AeroEqualizerProps {
  eq: EqSettings;
  onChange: (next: EqSettings) => void;
}

const BAND_LABELS = ["32", "64", "125", "250", "500", "1K", "2K", "4K", "8K", "16K"];

const PRESETS: { name: string; gains: number[] }[] = [
  { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: "Crystal Aero", gains: [3, 4, 2, 0, -1, 1, 3, 5, 6, 4] },
  { name: "Bass Boost", gains: [7, 6, 4.5, 2, 0, 0, 0, 1, 1.5, 1] },
  { name: "Vocal Clarity", gains: [-2, -1, 0, 2, 4, 4.5, 3, 1.5, 0, -1] },
  { name: "Electronic", gains: [5, 4.5, 2, 0, -1.5, 1, 2.5, 4, 5, 4] },
  { name: "Late Night", gains: [3, 2, 1, 0, 0, -1, -2, -3, -4, -4] },
];

export function AeroEqualizer({ eq, onChange }: AeroEqualizerProps) {
  const handleBandChange = (idx: number, val: number) => {
    const nextGains = [...eq.gainsDb];
    nextGains[idx] = val;
    onChange({ enabled: true, gainsDb: nextGains });
  };

  const applyPreset = (gains: number[]) => {
    onChange({ enabled: true, gainsDb: [...gains] });
  };

  return (
    <div className="eq-rack">
      <div className="eq-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className={`aero-btn ${eq.enabled ? "" : "subtle"}`}
            onClick={() => onChange({ ...eq, enabled: !eq.enabled })}
          >
            <Power size={14} />
            <span>{eq.enabled ? "EQ Active" : "EQ Bypassed"}</span>
          </button>

          <button
            type="button"
            className="aero-btn subtle"
            onClick={() => onChange({ ...eq, gainsDb: new Array(10).fill(0) })}
            title="Reset all bands to 0 dB"
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        </div>

        <div className="eq-presets">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              className="aero-btn subtle"
              style={{ padding: "6px 10px", fontSize: 12 }}
              onClick={() => applyPreset(p.gains)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className={`eq-sliders-panel ${eq.enabled ? "" : "bypassed"}`}>
        <div className="eq-scale-col" aria-hidden="true">
          <span>+12 dB</span>
          <span>+6 dB</span>
          <span>0 dB</span>
          <span>-6 dB</span>
          <span>-12 dB</span>
        </div>

        <div className="eq-bands-grid">
          {BAND_LABELS.map((label, idx) => {
            const val = eq.gainsDb[idx] ?? 0;
            const pct = ((val + 12) / 24) * 100;
            return (
              <div key={label} className="eq-band-col">
                <span className="eq-db-readout">
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                </span>
                <div className="eq-slider-wrap">
                  <div className="eq-slider-track-bg">
                    <div
                      className="eq-slider-fill"
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    className="eq-vertical-input"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    aria-label={`${label} Hz`}
                    onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                  />
                </div>
                <span className="eq-freq-label">{label} Hz</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="eq-footer-note">
        <Sliders size={14} />
        <span>
          Real-time 10-band Rust biquad DSP — adjustments apply instantly to playback and
          feed directly into the Frutiger Aero Visualizer.
        </span>
      </div>
    </div>
  );
}
