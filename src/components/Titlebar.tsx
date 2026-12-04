import { Maximize2, Minimize2, Minus, Music, Square, X } from "lucide-react";
import { api } from "../api";
import type { AeroTheme } from "../types";

interface TitlebarProps {
  theme: AeroTheme;
  onChangeTheme: (theme: AeroTheme) => void;
  miniMode: boolean;
  onToggleMiniMode: () => void;
}

const THEMES: { id: AeroTheme; label: string }[] = [
  { id: "sky", label: "Aero Sky (Light Glass)" },
  { id: "aurora", label: "Vista Aurora" },
  { id: "meadow", label: "Meadow Breeze" },
  { id: "aqua", label: "Aqua Reef" },
  { id: "midnight", label: "Midnight Aero" },
];

export function Titlebar({
  theme,
  onChangeTheme,
  miniMode,
  onToggleMiniMode,
}: TitlebarProps) {
  return (
    <header className="aero-titlebar" data-tauri-drag-region>
      <div className="titlebar-brand">
        <div className="brand-orb">
          <Music size={12} color="#ffffff" strokeWidth={2.5} />
        </div>
        <span className="brand-title">VistaVibe</span>
        <span className="brand-badge">Aero</span>
      </div>

      <div className="titlebar-controls">
        <div className="theme-pills" title="Switch Frutiger Aero theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`theme-dot ${t.id} ${theme === t.id ? "active" : ""}`}
              title={t.label}
              aria-label={`Theme: ${t.label}`}
              onClick={() => onChangeTheme(t.id)}
            />
          ))}
        </div>

        <div className="win-btns">
          <button
            type="button"
            className="win-btn"
            title={miniMode ? "Restore Full Player" : "Floating Mini-Player"}
            aria-label={miniMode ? "Restore Full Player" : "Floating Mini-Player"}
            onClick={onToggleMiniMode}
          >
            {miniMode ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
          </button>
          <button
            type="button"
            className="win-btn"
            aria-label="Minimize"
            onClick={() => void api.minimizeWindow()}
          >
            <Minus size={13} />
          </button>
          {!miniMode && (
            <button
              type="button"
              className="win-btn"
              aria-label="Maximize"
              onClick={() => void api.toggleMaximizeWindow()}
            >
              <Square size={11} />
            </button>
          )}
          <button
            type="button"
            className="win-btn close"
            aria-label="Close"
            onClick={() => void api.closeWindow()}
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </header>
  );
}
