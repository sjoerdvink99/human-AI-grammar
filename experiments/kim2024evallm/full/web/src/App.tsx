import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Editable, Workspace } from '../../shared/types';
import { api } from './api';
import { WorkspaceView } from './views/WorkspaceView';
import { ValidationView } from './views/ValidationView';
import { ExperimentView } from './views/ExperimentView';
import { UploadView } from './views/UploadView';
import { HistoryView } from './views/HistoryView';

interface AppCtx {
  ws: Workspace;
  editable: Editable;
  update: (patch: Partial<Editable>) => void;
  /** Persist pending edits immediately (before starting a job that reads them on the server). */
  flush: () => Promise<void>;
  refresh: () => Promise<void>;
  setError: (msg: string | null) => void;
}

const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;

const TABS = ['Workspace', 'Validation', 'Experiments', 'Upload outputs', 'History'] as const;
type Tab = (typeof TABS)[number];

function pickEditable(ws: Workspace): Editable {
  return {
    task: ws.task,
    criteria: ws.criteria,
    promptTemplates: ws.promptTemplates,
    evaluationSettings: ws.evaluationSettings,
    sampledInputIds: ws.sampledInputIds,
  };
}

export function App() {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [editable, setEditable] = useState<Editable | null>(null);
  const [tab, setTab] = useState<Tab>('Workspace');
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<Editable | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const next = await api.workspace();
    setWs(next);
    return void setEditable((cur) => cur ?? pickEditable(next));
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(String(e.message ?? e)));
  }, [refresh]);

  // Poll while generative jobs run so partial results stream into the views.
  const busy =
    !!ws &&
    (ws.runs.some((r) => r.status === 'running') ||
      ws.experiments.some((e) => e.status === 'running') ||
      ws.validation.status === 'running' ||
      ws.dataset.status === 'embedding');
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => refresh().catch(() => {}), 1500);
    return () => window.clearInterval(id);
  }, [busy, refresh]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (pending.current) {
      const e = pending.current;
      pending.current = null;
      await api.saveEditable(e);
    }
  }, []);

  const update = useCallback(
    (patch: Partial<Editable>) => {
      setEditable((cur) => {
        const next = { ...cur!, ...patch };
        pending.current = next;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flush(), 400);
        return next;
      });
    },
    [flush],
  );

  if (!ws || !editable) return <div className="loading">{error ?? 'Loading workspace…'}</div>;

  return (
    <Ctx.Provider value={{ ws, editable, update, flush, refresh, setError }}>
      <header className="topbar">
        <div className="brand">
          System&nbsp;X <span className="muted">· prompt comparison & evaluation</span>
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <button
          className="ghost small"
          onClick={async () => {
            if (!confirm('Reset the whole workspace? This deletes dataset, runs, experiments and history.')) return;
            const fresh = await api.reset();
            setWs(fresh);
            setEditable(pickEditable(fresh));
          }}
        >
          Reset workspace
        </button>
      </header>
      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}
      <main>
        {tab === 'Workspace' && <WorkspaceView />}
        {tab === 'Validation' && <ValidationView />}
        {tab === 'Experiments' && <ExperimentView />}
        {tab === 'Upload outputs' && <UploadView />}
        {tab === 'History' && <HistoryView />}
      </main>
    </Ctx.Provider>
  );
}
