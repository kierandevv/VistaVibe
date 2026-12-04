import { useState } from "react";
import {
  Clock,
  Disc3,
  FileAudio,
  FolderOpen,
  FolderPlus,
  Heart,
  ListMusic,
  Mic2,
  Music2,
  Plus,
  Radio,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type { ActiveView, Playlist } from "../types";

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  trackCount: number;
  favoriteCount: number;
  albumCount: number;
  artistCount: number;
  folderCount: number;
  playlists: Playlist[];
  onAddFolder: () => void;
  onAddFiles: () => void;
  onRescan: () => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onImportM3u: () => void;
  eqEnabled: boolean;
  isRadioPlaying: boolean;
  isBusy: boolean;
}

export function Sidebar({
  activeView,
  onSelectView,
  trackCount,
  favoriteCount,
  albumCount,
  artistCount,
  folderCount,
  playlists,
  onAddFolder,
  onAddFiles,
  onRescan,
  onCreatePlaylist,
  onDeletePlaylist,
  onImportM3u,
  eqEnabled,
  isRadioPlaying,
  isBusy,
}: SidebarProps) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName("");
    setCreating(false);
  };

  return (
    <aside className="glass-panel aero-sidebar">
      <div>
        <div className="sidebar-section-title">Library</div>
        <nav className="nav-list">
          <button
            type="button"
            className={`nav-item ${activeView.type === "all" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "all" })}
          >
            <Music2 size={16} />
            <span>All Tracks</span>
            <span className="nav-count">{trackCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "favorites" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "favorites" })}
          >
            <Heart size={16} />
            <span>Favorites</span>
            <span className="nav-count">{favoriteCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "recent" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "recent" })}
          >
            <Clock size={16} />
            <span>Recently Played</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "visualizer" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "visualizer" })}
          >
            <Sparkles size={16} />
            <span>Visualizer</span>
            <span className="nav-count">Live</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "lyrics" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "lyrics" })}
          >
            <Mic2 size={16} />
            <span>Lyrics</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "equalizer" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "equalizer" })}
          >
            <Sliders size={16} />
            <span>Equalizer</span>
            <span className="nav-count">{eqEnabled ? "On" : "Off"}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "radio" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "radio" })}
          >
            <Radio size={16} />
            <span>Internet Radio</span>
            {isRadioPlaying && <span className="nav-count">LIVE</span>}
          </button>

          <button
            type="button"
            className={`nav-item ${
              activeView.type === "albums" || activeView.type === "album" ? "active" : ""
            }`}
            onClick={() => onSelectView({ type: "albums" })}
          >
            <Disc3 size={16} />
            <span>Albums</span>
            <span className="nav-count">{albumCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${
              activeView.type === "artists" || activeView.type === "artist" ? "active" : ""
            }`}
            onClick={() => onSelectView({ type: "artists" })}
          >
            <Users size={16} />
            <span>Artists</span>
            <span className="nav-count">{artistCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeView.type === "folders" ? "active" : ""}`}
            onClick={() => onSelectView({ type: "folders" })}
          >
            <FolderOpen size={16} />
            <span>Folders</span>
            <span className="nav-count">{folderCount}</span>
          </button>
        </nav>
      </div>

      <div className="sidebar-actions">
        <button
          type="button"
          className="aero-btn"
          onClick={onAddFolder}
          disabled={isBusy}
          title="Scan a folder recursively for audio files"
        >
          <FolderPlus size={14} />
          <span>Folder</span>
        </button>
        <button
          type="button"
          className="aero-btn subtle"
          onClick={onAddFiles}
          disabled={isBusy}
          title="Add individual audio files"
        >
          <FileAudio size={14} />
          <span>Files</span>
        </button>
      </div>

      <button
        type="button"
        className="aero-btn subtle"
        onClick={onRescan}
        disabled={isBusy || folderCount === 0}
        style={{ width: "100%" }}
      >
        <RefreshCw size={14} />
        <span>{isBusy ? "Scanning..." : "Rescan Folders"}</span>
      </button>

      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div className="sidebar-section-title">
          <span>Playlists</span>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="mini-icon-btn"
              title="Import M3U Playlist"
              onClick={onImportM3u}
            >
              <Upload size={13} />
            </button>
            <button
              type="button"
              className="mini-icon-btn"
              title="New Playlist"
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        {creating && (
          <form className="new-playlist-form" onSubmit={handleSubmit}>
            <input
              type="text"
              className="aero-input"
              placeholder="Playlist name..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
          </form>
        )}

        <div className="playlists-scroll">
          {playlists.length === 0 ? (
            <div style={{ padding: "8px", fontSize: 12, color: "var(--text-muted)" }}>
              No playlists yet. Click + to create one or import an .m3u file.
            </div>
          ) : (
            playlists.map((pl) => {
              const isActive =
                activeView.type === "playlist" && activeView.playlistId === pl.id;
              return (
                <div key={pl.id} className="playlist-row">
                  <button
                    type="button"
                    className={`nav-item ${isActive ? "active" : ""}`}
                    onClick={() => onSelectView({ type: "playlist", playlistId: pl.id })}
                  >
                    <ListMusic size={15} />
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {pl.name}
                    </span>
                    <span className="nav-count">{pl.trackIds.length}</span>
                  </button>
                  <button
                    type="button"
                    className="playlist-delete-btn"
                    title="Delete playlist"
                    onClick={() => onDeletePlaylist(pl.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
