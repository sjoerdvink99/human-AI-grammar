import { useEffect } from 'react';
import { useApp } from './store';
import { DataPanel } from './components/DataPanel';
import { RequestPanel } from './components/RequestPanel';
import { Recommendations, Related } from './components/Gallery';
import { MainView } from './components/MainView';
import { EditPanel } from './components/EditPanel';
import { ComposedView } from './components/ComposedView';
import { Inspector } from './components/Inspector';

export default function App() {
  const { r3_schema, recommend, error, p1_profile } = useApp();
  // Profile the bundled sample once on start so the app opens on a usable state.
  useEffect(() => {
    if (!useApp.getState().r3_schema) p1_profile();
  }, [p1_profile]);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted small">constraint-based chart recommender · every step is a deterministic tool</span>
      </header>
      {error && <div className="banner error">{error}</div>}
      <div className="layout">
        <aside className="sidebar">
          <DataPanel />
          <RequestPanel />
        </aside>
        <main className="center">
          {!recommend && r3_schema && (
            <div className="placeholder big">Pick fields of interest (or none) and press <b>Recommend charts</b>.</div>
          )}
          <Recommendations />
          <Related />
        </main>
        <aside className="right">
          <MainView />
          <EditPanel />
          <ComposedView />
        </aside>
      </div>
      <Inspector />
    </div>
  );
}
