import { useEffect, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from './api.ts';
import { CompareView } from './CompareView.tsx';
import { InspectView } from './InspectView.tsx';
import { NetworkView } from './NetworkView.tsx';
import { ThinkingMapView } from './ThinkingMapView.tsx';

export interface Ctx {
  s: Session;
  /** Run a server step: shows a busy label while it runs, then replaces the session. */
  run: (label: string, path: string, body?: unknown) => Promise<void>;
  /** Run a server step returning a non-session result. */
  call: <T>(label: string, path: string, body?: unknown) => Promise<T | null>;
  busy: string | null;
  goTo: (tab: Tab) => void;
}

type Tab = 'network' | 'map' | 'compare' | 'inspect';
const TABS: [Tab, string, string][] = [
  ['network', '1 · Kansei network', 'Process 1'],
  ['map', '2 · Thinking map', 'Processes 2–5'],
  ['compare', '3 · Compare', 'Process 6'],
  ['inspect', '4 · Inspect & refine', 'Process 7'],
];

export function App() {
  const [s, setS] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>('network');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { fetch('/api/session').then((r) => r.json()).then((x: Session) => { setS(x); if (x.thinkingMap) setTab('map'); }); }, []);

  async function call<T>(label: string, path: string, body?: unknown): Promise<T | null> {
    setBusy(label); setError(null);
    try { return await api<T>(path, body ?? {}); } catch (e) { setError((e as Error).message); return null; } finally { setBusy(null); }
  }
  async function run(label: string, path: string, body?: unknown) {
    const next = await call<Session>(label, path, body);
    if (next) setS(next);
  }

  if (!s) return <div className="loading">Loading…</div>;
  const ctx: Ctx = { s, run, call, busy, goTo: setTab };
  return (
    <div className="app">
      <header>
        <h1>Kansei Design Studio</h1>
        <nav>
          {TABS.map(([id, label, hint]) => (
            <button key={id} className={tab === id ? 'tab active' : 'tab'} onClick={() => setTab(id)} title={hint}>{label}</button>
          ))}
        </nav>
        <button className="ghost" onClick={() => confirm('Reset the whole session?') && run('Resetting', '/api/reset')}>Reset</button>
      </header>
      {busy && <div className="busy"><span className="spinner" /> {busy}… <small>(model calls can take up to a minute)</small></div>}
      {error && <div className="error" onClick={() => setError(null)}>{error} <small>(click to dismiss)</small></div>}
      <main>
        {tab === 'network' && <NetworkView {...ctx} />}
        {tab === 'map' && <ThinkingMapView {...ctx} />}
        {tab === 'compare' && <CompareView {...ctx} />}
        {tab === 'inspect' && <InspectView {...ctx} />}
      </main>
    </div>
  );
}
