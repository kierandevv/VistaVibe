# VistaVibe

An open-source, **Frutiger Aero** themed local PC music player built with **Rust** and **Tauri v2**.

## Download & Install (Windows)

1. Go to the **[Latest Release](https://github.com/kierandevv/VistaVibe/releases/latest)**.
2. Download **`VistaVibe_0.1.1_x64-setup.exe`** (recommended) or **`VistaVibe_0.1.1_x64_en-US.msi`**.
3. Run the installer — no Rust or Node.js required!

## Features

- **Authentic Modern Frutiger Aero UI:** Clear frosted liquid-glass panels, glossy specular highlights, sunlit clouds & meadow horizon, animated bokeh bubbles, custom Vista-style Aero titlebar, and a WMP 11–inspired glowing Play/Pause glass orb.
- **5 Built-in Aero Themes:** *Aero Sky* (light crystal glass), *Vista Aurora*, *Meadow Breeze*, *Aqua Reef*, and *Midnight Aero*.
- **Real-Time Rust FFT Visualizer:** 3 switchable 60 FPS modes powered by `rustfft` — **Liquid Aurora**, **Aqua Spectrum**, and interactive **Bubble Reef** (mouse water currents, click-to-pop ripples, bass shockwaves, and treble sparkles).
- **Live 10-Band Rust Biquad Equalizer:** Real-time DSP (`32 Hz` – `16 kHz`, `±12 dB`) with presets (*Crystal Aero*, *Bass Boost*, *Vocal Clarity*, *Electronic*, *Late Night*, *Flat*).
- **Local Music Library:** MP3, FLAC, WAV, OGG, M4A, AAC, and OPUS via `rodio` + `symphonia`; recursive folder scanning, drag-and-drop import, lazy-loaded album cover art (`lofty`), Favorites, Recently Played, Up Next queue drawer, and `.m3u` playlist import/export.
- **Synced Aero Lyrics:** Reads sidecar `.lrc` files and embedded lyrics tags with auto-scrolling glow and click-to-seek.
- **Internet Radio:** Curated Frutiger Aero / Ambient / Lo-Fi stations plus live Radio Browser search.
- **Desktop Polish:** Floating always-on-top **Aero Mini-Player**, **Sleep Timer**, and native **Windows System Tray** controls.

## Prerequisites

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) (v20+)
- Windows 10/11 (WebView2 is preinstalled on Windows 11)

## Development

```bash
npm install
npm run tauri dev
```

## Build Standalone Windows Installer

```bash
npm run tauri build
```

Installers are generated in `src-tauri/target/release/bundle/`.

## License

MIT License — see [LICENSE](LICENSE) for details.
