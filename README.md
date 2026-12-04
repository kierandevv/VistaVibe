# VistaVibe

An open-source, Frutiger Aero themed local PC music player built with **Rust** and **Tauri v2**.

## Features

- **Authentic Frutiger Aero UI:** Frosted glass panels, glossy specular highlights, animated bokeh bubbles & aurora ribbons, custom Vista-style Aero titlebar, and a WMP 11–inspired glowing Play/Pause glass orb.
- **4 Built-in Aero Themes:** *Vista Aurora*, *Meadow Breeze*, *Aqua Reef*, and *Midnight Aero*.
- **Rust Audio Engine:** Powered by `rodio` + `symphonia` supporting **MP3, FLAC, WAV, OGG, M4A, AAC, and OPUS**.
- **Local Music Library:** Recursive folder scanning, drag-and-drop files or folders, automatic tag & embedded album art reading via `lofty`, instant search, sorting, and Album / Artist / Folder views.
- **Playlists:** Create & manage playlists, plus `.m3u` playlist import and export.

## Prerequisites

- [Rust](https://rustup.rs/) (stable toolchain)
- [Node.js](https://nodejs.org/) (v20+)
- Windows 10/11 (WebView2 is preinstalled on Windows 11)

## Development

```bash
npm install
npm run tauri dev
```

## Build Installer

```bash
npm run tauri build
```

## License

MIT License — see [LICENSE](LICENSE) for details.
