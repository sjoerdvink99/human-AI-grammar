import { useEffect } from 'react';
import { useStore, type Tab } from './store';
import { LibraryView } from './views/LibraryView';
import { MindMapView } from './views/MindMapView';
import { StudioPanel } from './views/StudioPanel';
import { SpaceView } from './views/SpaceView';
import { AttributionView } from './views/AttributionView';

const TABS: { id: Tab; label: string }[] = [
  { id: 'library', label: '1 · Library' },
  { id: 'map', label: '2 · Mind map' },
  { id: 'space', label: '3 · Image space' },
];

export function App() {
  const { ws, tab, setTab, load, busy, error, reset, attributionFor } = useStore();
  useEffect(() => {
    load().catch((e) => useStore.setState({ error: String(e) }));
  }, [load]);

  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>
        <span className="spacer" />
        {ws?.brief && <span className="brief-chip" title="r5 design brief">{ws.brief}</span>}
        <button className="ghost" onClick={() => confirm('Start over? This clears the vocabulary, mind map, recipe and generations.') && reset()}>Reset</button>
      </header>
      {(busy || error) && (
        <div className={`status ${error ? 'err' : ''}`}>
          {busy && <><span className="spinner" /><code>{busy.step}</code> {busy.label}</>}
          {error && !busy && <>{error} <button className="ghost" onClick={() => useStore.setState({ error: null })}>dismiss</button></>}
        </div>
      )}
      <main>
        {!ws ? <p className="muted pad">Loading…</p> : tab === 'library' ? <LibraryView /> : tab === 'space' ? <SpaceView /> : (
          <div className="mapwrap">
            <MindMapView />
            <StudioPanel />
          </div>
        )}
      </main>
      {attributionFor && <AttributionView key={attributionFor.image} />}
    </div>
  );
}
