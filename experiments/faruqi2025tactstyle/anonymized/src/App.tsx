import { useCallback, useState } from 'react';
import { type AppState, type SetState, initialState } from './state';
import { TrainView } from './views/TrainView';
import { GenerateView } from './views/GenerateView';
import { RefineView } from './views/RefineView';
import { ExportView } from './views/ExportView';

const TABS = [
  { key: 'train', label: '1 · Train', sub: 'process 1' },
  { key: 'generate', label: '2 · Generate', sub: 'process 2' },
  { key: 'refine', label: '3 · Refine', sub: 'process 3' },
  { key: 'export', label: '4 · Export', sub: 'process 4' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export function App() {
  const [state, setState] = useState<AppState>(initialState);
  const [tab, setTab] = useState<TabKey>('train');
  const set: SetState = useCallback(
    (patch) => setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    [],
  );

  const status: [string, boolean][] = [
    ['r4 weights', !!state.weights],
    ['r5 base', !!state.baseTerrain],
    ['r7 working', !!state.workingTerrain],
    [`r7 rounds: ${state.workingHistory.length}`, state.workingHistory.length > 0],
  ];

  return (
    <div className="app">
      <header className="top">
        <h1>System X <span>terrain studio</span></h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.key} className={t.key === tab ? 'tab active' : 'tab'} onClick={() => setTab(t.key)}>
              {t.label}
              <small>{t.sub}</small>
            </button>
          ))}
        </nav>
        <div className="status">
          {status.map(([l, ok]) => (
            <span key={l} className={ok ? 'pill ok' : 'pill'}>{l}</span>
          ))}
        </div>
      </header>
      <main>
        {/* views stay mounted so per-process state survives tab switches */}
        <div hidden={tab !== 'train'}><TrainView state={state} set={set} /></div>
        <div hidden={tab !== 'generate'}><GenerateView state={state} set={set} /></div>
        <div hidden={tab !== 'refine'}><RefineView state={state} set={set} /></div>
        <div hidden={tab !== 'export'}><ExportView state={state} /></div>
      </main>
    </div>
  );
}
