import { useState } from 'react';
import { useStore } from './store';
import { Process1 } from './views/Process1';
import { Process2 } from './views/Process2';
import { Process3 } from './views/Process3';
import { Process4 } from './views/Process4';
import { Process5 } from './views/Process5';
import { Process6 } from './views/Process6';

const TABS = [
  { key: 'p1', label: '1 · Generate & train', el: <Process1 /> },
  { key: 'p2', label: '2 · Results', el: <Process2 /> },
  { key: 'p3', label: '3 · Steer mix', el: <Process3 /> },
  { key: 'p4', label: '4 · Instruction map', el: <Process4 /> },
  { key: 'p5', label: '5 · Errors & corrections', el: <Process5 /> },
  { key: 'p6', label: '6 · Checkpoints', el: <Process6 /> },
];

export function App() {
  const { state, update, reset } = useStore();
  const [tab, setTab] = useState('p1');
  const ready = (k: string) => {
    const r = state.rounds[state.current];
    if (k === 'p4') return !!r.generated;
    if (k === 'p1') return true;
    return !!r.results;
  };
  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <span className="muted">synthetic instruction data → student training → evaluation</span>
        <span className="grow" />
        <label>
          Round{' '}
          <select value={state.current} onChange={(e) => update((s) => ({ ...s, current: Number(e.target.value) }))}>
            {state.rounds.map((r, i) => (
              <option key={i} value={i}>
                {r.index}
                {r.results ? ` — ${Math.round(((r.results.filter((x) => x.points >= 2).length) / (r.results.length || 1)) * 100)}% A+B` : ''}
              </option>
            ))}
          </select>
        </label>
        <button
          className="link"
          onClick={() => {
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'system-x-session.json';
            a.click();
          }}
        >
          export session
        </button>
        <button className="link" onClick={() => confirm('Reset all state?') && reset()}>
          reset
        </button>
      </header>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)} title={ready(t.key) ? '' : 'inputs not available yet'}>
            {t.label}
            {!ready(t.key) && <span className="dot" />}
          </button>
        ))}
      </nav>
      <main>{TABS.find((t) => t.key === tab)!.el}</main>
    </div>
  );
}
