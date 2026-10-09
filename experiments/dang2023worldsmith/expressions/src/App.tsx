import { useCallback, useEffect, useRef, useState } from 'react';
import { loadProject, saveProject } from './api.ts';
import { emptyProject, type Project, type Svg, type Tile, type TileVersion } from './shared/types.ts';
import { svgDataUrl, uid } from './shared/svg.ts';
import { currentSvg } from './shared/tools.ts';
import { TileStudio } from './views/TileStudio.tsx';
import { HistoryView } from './views/HistoryView.tsx';
import { WorldView } from './views/WorldView.tsx';

export type Update = (fn: (p: Project) => Project) => void;
type Tab = 'studio' | 'history' | 'world';

/** Shared mutations used by several processes. */
export const actions = {
  addTile(p: Project, svg: Svg, prompt: string, source: TileVersion['source']): Project {
    const tile: Tile = {
      id: uid('t'),
      name: `Tile ${p.tiles.length + 1}`,
      versions: [{ svg, prompt, source, createdAt: Date.now() }],
      current: 0,
    };
    return { ...p, tiles: [...p.tiles, tile], currentTileId: tile.id };
  },
  addVersion(p: Project, tileId: string, svg: Svg, prompt: string, source: TileVersion['source'], note?: string): Project {
    return {
      ...p,
      tiles: p.tiles.map((t) =>
        t.id === tileId
          ? { ...t, versions: [...t.versions, { svg, prompt, source, note, createdAt: Date.now() }], current: t.versions.length }
          : t,
      ),
    };
  },
};

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState<Tab>('studio');
  const [saved, setSaved] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    loadProject()
      .then((p) => setProject({ ...emptyProject(), ...p }))
      .catch(() => setProject(emptyProject()));
  }, []);

  const update: Update = useCallback((fn) => {
    setProject((p) => {
      if (!p) return p;
      const next = fn(p);
      setSaved(false);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => saveProject(next).then(() => setSaved(true)), 700);
      return next;
    });
  }, []);

  if (!project) return <div className="loading">Loading project…</div>;

  return (
    <div className="app">
      <header className="top">
        <h1>Tile World</h1>
        <nav>
          {(
            [
              ['studio', 'Tile Studio'],
              ['history', 'History'],
              ['world', 'World'],
            ] as [Tab, string][]
          ).map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </nav>
        <span className="small save">{saved ? 'Saved' : 'Saving…'}</span>
      </header>
      <aside className="library">
        <h3>Tiles</h3>
        {project.tiles.length === 0 && <p className="small">Generate a tile to start.</p>}
        <div className="lib-grid">
          {project.tiles.map((t) => (
            <div
              key={t.id}
              className={`lib-item ${project.currentTileId === t.id ? 'on' : ''}`}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/tile', t.id)}
              onClick={() => {
                update((p) => ({ ...p, currentTileId: t.id }));
                if (tab === 'history') setTab('studio');
              }}
              title={`${t.name} — ${t.versions[t.current].prompt}`}
            >
              <img src={svgDataUrl(currentSvg(t))} alt={t.name} draggable={false} />
              <span>
                {t.name}
                {t.versions.length > 1 ? ` · v${t.current + 1}/${t.versions.length}` : ''}
              </span>
              <button
                className="x"
                title="Delete tile"
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`Delete ${t.name}?`))
                    update((p) => ({
                      ...p,
                      tiles: p.tiles.filter((x) => x.id !== t.id),
                      layout: p.layout.filter((c) => c.tileId !== t.id),
                      currentTileId: p.currentTileId === t.id ? null : p.currentTileId,
                    }));
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <h3>Assets</h3>
        {project.assets.length === 0 && <p className="small">Create assets from the History tab.</p>}
        <div className="lib-grid">
          {project.assets.map((a) => (
            <div key={a.id} className="lib-item" title={a.prompt}>
              <img className="checker" src={svgDataUrl(a.svg)} alt={a.prompt} />
              <span>{a.prompt.slice(0, 28)}</span>
              <button className="x" title="Delete asset" onClick={() => update((p) => ({ ...p, assets: p.assets.filter((x) => x.id !== a.id) }))}>
                ✕
              </button>
            </div>
          ))}
        </div>
      </aside>
      <main>
        {tab === 'studio' && <TileStudio project={project} update={update} />}
        {tab === 'history' && <HistoryView project={project} update={update} />}
        {tab === 'world' && <WorldView project={project} update={update} />}
      </main>
    </div>
  );
}
