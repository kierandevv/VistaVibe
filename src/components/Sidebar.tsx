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
      <div className="sidebar-scroll">
        <div>
          <div className="sidebar-section-title">Library</div>
          <nav className="nav-list">
            <button
              type="button"
              className={`nav-item ${activeView.type === "all" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "all" })}
            >
              <Music2 size={15} />
              <span>All Tracks</span>
              {trackCount > 0 && <span className="nav-count">{trackCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-item ${activeView.type === "favorites" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "favorites" })}
            >
              <Heart size={15} />
              <span>Favorites</span>
              {favoriteCount > 0 && <span className="nav-count">{favoriteCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-item ${
                activeView.type === "albums" || activeView.type === "album" ? "active" : ""
              }`}
              onClick={() => onSelectView({ type: "albums" })}
            >
              <Disc3 size={15} />
              <span>Albums</span>
              {albumCount > 0 && <span className="nav-count">{albumCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-item ${
                activeView.type === "artists" || activeView.type === "artist" ? "active" : ""
              }`}
              onClick={() => onSelectView({ type: "artists" })}
            >
              <Users size={15} />
              <span>Artists</span>
              {artistCount > 0 && <span className="nav-count">{artistCount}</span>}
            </button>

            <button
              type="button"
              className={`nav-item ${activeView.type === "recent" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "recent" })}
            >
              <Clock size={15} />
              <span>Recently Played</span>
            </button>
          </nav>
        </div>

        <div>
          <div className="sidebar-section-title">Experience</div>
          <nav className="nav-list">
            <button
              type="button"
              className={`nav-item ${activeView.type === "visualizer" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "visualizer" })}
            >
              <Sparkles size={15} />
              <span>Visualizer</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeView.type === "lyrics" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "lyrics" })}
            >
              <Mic2 size={15} />
              <span>Lyrics</span>
            </button>

            <button
              type="button"
              className={`nav-item ${activeView.type === "equalizer" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "equalizer" })}
            >
              <Sliders size={15} />
              <span>Equalizer</span>
              {eqEnabled && <span className="nav-count">On</span>}
            </button>

            <button
              type="button"
              className={`nav-item ${activeView.type === "radio" ? "active" : ""}`}
              onClick={() => onSelectView({ type: "radio" })}
            >
              <Radio size={15} />
              <span>Radio</span>
              {isRadioPlaying && <span className="nav-count">Live</span>}
            </button>
          </nav>
        </div>

        <div>
          <div className="sidebar-section-title">
            <span>Playlists</span>
            <div style={{ display: "flex", gap: 2 }}>
              <button
                type="button"
                className="mini-icon-btn"
                title="Import M3U Playlist"
                onClick={onImportM3u}
              >
                <Upload size={12} />
              </button>
              <button
                type="button"
                className="mini-icon-btn"
                title="New Playlist"
                onClick={() => setCreating((v) => !v)}
              >
                <Plus size={13} />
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

          <div className="nav-list">
            {playlists.length === 0 ? (
              <div style={{ padding: "4px 8px", fontSize: 12, color: "var(--text-muted)" }}>
                Click + to create a playlist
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
                      <ListMusic size={14} />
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
      </div>

      {/* Compact Library Footer Bar */}
      <div className="sidebar-footer">
        <button
          type="button"
          className="aero-btn"
          style={{ flex: 1, padding: "7px 10px", fontSize: 12 }}
          onClick={onAddFolder}
          disabled={isBusy}
          title="Add Music Folder"
        >
          <FolderPlus size={14} />
          <span>Add Music</span>
        </button>
        <button
          type="button"
          className="mini-icon-btn footer-icon"
          onClick={onAddFiles}
          disabled={isBusy}
          title="Add Audio Files"
        >
          <FileAudio size={15} />
        </button>
        <button
          type="button"
          className={`mini-icon-btn footer-icon ${activeView.type === "folders" ? "active" : ""}`}
          onClick={() => onSelectView({ type: "folders" })}
          title={`Watched Folders (${folderCount})`}
        >
          <FolderOpen size={15} />
        </button>
        <button
          type="button"
          className="mini-icon-btn footer-icon"
          onClick={onRescan}
          disabled={isBusy || folderCount === 0}
          title="Rescan Folders"
        >
          <RefreshCw size={14} />
        </button>
      </div>
    </aside>
  );
}
