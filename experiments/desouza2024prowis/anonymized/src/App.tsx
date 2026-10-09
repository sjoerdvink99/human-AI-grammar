import { useEffect } from 'react';
import { useStore, type Tab } from './store.ts';
import { SetupPanel } from './components/SetupPanel.tsx';
import { RunTreePanel } from './components/RunTree.tsx';
import { EnsemblePanel } from './panels/EnsemblePanel.tsx';
import { WorldLinesPanel } from './panels/WorldLinesPanel.tsx';
import { ComparePanel } from './panels/ComparePanel.tsx';
import { ExceedancePanel } from './panels/ExceedancePanel.tsx';

const TABS: { key: Tab; label: string }[] = [
  { key: 'ensemble', label: 'Ensemble' },
  { key: 'worldlines', label: 'World lines' },
  { key: 'compare', label: 'Compare' },
  { key: 'exceedance', label: 'Exceedance' },
];

export function App() {
  const { tab, set, poll } = useStore();

  // keep job statuses (r17) and results (r8) in sync with the scheduler
  useEffect(() => {
    let alive = true;
    const loop = async () => {
      try {
        await poll();
      } catch {
        /* server not reachable yet */
      }
      if (alive) setTimeout(loop, 500);
    };
    loop();
    return () => {
      alive = false;
    };
  }, [poll]);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Flood-scenario ensembles: set up, run, steer, branch and compare</span>
      </header>
      <main>
        <SetupPanel />
        <RunTreePanel />
        <section className="panel analysis-panel">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => set({ tab: t.key })}>
                {t.label}
              </button>
            ))}
          </nav>
          {tab === 'ensemble' && <EnsemblePanel />}
          {tab === 'worldlines' && <WorldLinesPanel />}
          {tab === 'compare' && <ComparePanel />}
          {tab === 'exceedance' && <ExceedancePanel />}
        </section>
      </main>
    </div>
  );
}
