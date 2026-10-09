import { useState } from 'react';
import { SpecEditor } from './components/SpecEditor';
import { EvaluateView } from './views/EvaluateView';
import { ExploreView } from './views/ExploreView';
import { GenerateView } from './views/GenerateView';
import { RefineView } from './views/RefineView';
import { DEFAULT_CONSTRAINTS, DEFAULT_SPEC, useAppState } from './state';

type Tab = 'generate' | 'explore' | 'refine' | 'evaluate';

const TABS: { id: Tab; label: string; processes: string }[] = [
  { id: 'generate', label: 'Specify & generate', processes: 'P1 · P2' },
  { id: 'explore', label: 'Explore variants', processes: 'P3' },
  { id: 'refine', label: 'Refine', processes: 'P4 · P5' },
  { id: 'evaluate', label: 'Evaluate & export', processes: 'P6' },
];

export function App() {
  const app = useAppState();
  const [tab, setTab] = useState<Tab>('generate');

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">synthetic data designer</span></h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'tab on' : 'tab'} onClick={() => setTab(t.id)}>
              {t.label} <span className="muted small">{t.processes}</span>
            </button>
          ))}
        </nav>
      </header>
      <div className="layout">
        <aside>
          <SpecEditor spec={app.spec} onChange={app.setSpec} />
          <button
            className="link small"
            onClick={() => {
              app.setSpec(DEFAULT_SPEC);
              app.setConstraints(DEFAULT_CONSTRAINTS);
            }}
          >
            reset specification and constraints
          </button>
        </aside>
        <main>
          {tab === 'generate' && <GenerateView app={app} />}
          {tab === 'explore' && <ExploreView app={app} onPicked={() => setTab('refine')} />}
          {tab === 'refine' && <RefineView app={app} goExplore={() => setTab('explore')} />}
          {tab === 'evaluate' && <EvaluateView app={app} goExplore={() => setTab('explore')} />}
        </main>
      </div>
    </div>
  );
}
