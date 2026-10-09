// Tiles of the world (select a tile to edit it) and the reusable asset library (drag source for P8).
import { useStore } from '../store';
import { svgDataUrl } from '../tools';

export function Sidebar() {
  const { project, view, selectTile, addTile, removeAsset, patchEditor } = useStore();
  return (
    <aside className="sidebar">
      <div className="panel-head"><h3>Tiles</h3><button className="ghost" onClick={addTile}>+ Tile</button></div>
      <div className="tile-list">
        {project.tiles.map((t) => (
          <button key={t.id} className={'tile-item' + (view === 'tile' && t.id === project.selectedTileId ? ' on' : '')} onClick={() => selectTile(t.id)}>
            <div className="thumb">{t.image ? <img src={svgDataUrl(t.image)} alt="" /> : <span className="muted">empty</span>}</div>
            <span>{t.name}</span>
          </button>
        ))}
      </div>

      <div className="panel-head"><h3>Asset library</h3></div>
      {!project.assets.length && <p className="muted small">Create assets with “+ Asset branch” in the history, then drag them onto a tile in “Blend asset”.</p>}
      <div className="asset-grid">
        {project.assets.map((a) => (
          <div key={a.id} className="asset" draggable title={a.prompt}
            onDragStart={(e) => { e.dataTransfer.setData('text/asset-id', a.id); patchEditor({ mode: 'blend' }); }}>
            <img src={svgDataUrl(a.svg)} alt={a.name} draggable={false} />
            <span>{a.name}</span>
            <button className="ghost small" onClick={() => removeAsset(a.id)} title="remove from library">✕</button>
          </div>
        ))}
      </div>
    </aside>
  );
}
