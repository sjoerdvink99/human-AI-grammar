import { useEffect } from 'react';
import { useStore } from './store';
import { Sidebar } from './components/Sidebar';
import { Editor } from './components/Editor';
import { HistoryTree } from './components/HistoryTree';
import { WorldView } from './components/WorldView';

export function App() {
  const { loaded, init, project, view, setView, candidateCount, setCandidateCount } = useStore();
  useEffect(() => { void init(); }, [init]);
  if (!loaded) return <div className="loading">Loading project…</div>;
  const tile = project.tiles.find((t) => t.id === project.selectedTileId) ?? project.tiles[0];

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">world builder</span></h1>
        <div className="tabs">
          <button className={view === 'tile' ? 'tab on' : 'tab'} onClick={() => setView('tile')}>Tile editor</button>
          <button className={view === 'world' ? 'tab on' : 'tab'} onClick={() => setView('world')}>World canvas</button>
        </div>
        <label className="field row small">
          <span>Candidates per request</span>
          <select value={candidateCount} onChange={(e) => setCandidateCount(+e.target.value)}>
            {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
      </header>
      <main className={view === 'world' ? 'main world-mode' : 'main'}>
        <Sidebar />
        {view === 'tile' && tile ? (
          <>
            <Editor tile={tile} />
            <HistoryTree tile={tile} />
          </>
        ) : (
          <WorldView />
        )}
      </main>
    </div>
  );
}
