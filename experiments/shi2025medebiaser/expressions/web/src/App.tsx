import { useCallback, useEffect, useState } from 'react';
import type { Job, WorkspaceSummary } from '../../shared/types.ts';
import { api, getState, pollJob } from './api.ts';
import { DatasetView } from './components/DatasetView.tsx';
import { TrainView } from './components/TrainView.tsx';
import { RoundView } from './components/RoundView.tsx';
import { LossChart } from './components/Charts.tsx';

export type Role = 'human_1' | 'human_2';
export const ROLE_NAMES: Record<Role, string> = { human_1: 'Domain expert', human_2: 'ML reviewer' };

export interface Ctx {
  state: WorkspaceSummary;
  role: Role;
  refresh: () => Promise<void>;
  startJob: (path: string, body?: unknown) => Promise<Job | null>;
  setError: (e: string | null) => void;
  busy: boolean;
}

type Tab = 'dataset' | 'train' | 'refine';

export function App() {
  const [state, setState] = useState<WorkspaceSummary | null>(null);
  const [tab, setTab] = useState<Tab>('dataset');
  const [role, setRole] = useState<Role>('human_1');
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState(await getState());
  }, []);
  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  const startJob = useCallback(
    async (path: string, body?: unknown) => {
      setError(null);
      try {
        const j = await api<Job>(path, { method: 'POST', json: body ?? {} });
        setJob(j);
        const final = await pollJob(j.id, setJob);
        await refresh();
        if (final.status === 'error') setError(final.error ?? 'Job failed');
        else setTimeout(() => setJob((cur) => (cur?.id === final.id ? null : cur)), 1200);
        return final;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setJob(null);
        return null;
      }
    },
    [refresh],
  );

  if (!state) return <div className="loading">Loading workspace…</div>;
  const ctx: Ctx = { state, role, refresh, startJob, setError, busy: job?.status === 'running' };
  const steps: { id: Tab; label: string; enabled: boolean; hint: string }[] = [
    { id: 'dataset', label: '1 · Dataset', enabled: true, hint: 'images, labels, statistics' },
    { id: 'train', label: '2 · Model & training', enabled: !!state.labels, hint: 'choose, configure, train' },
    { id: 'refine', label: '3 · Analyze & refine', enabled: state.rounds.length > 0, hint: 'heatmaps, masks, review' },
  ];

  return (
    <div className="app">
      <header>
        <div className="brand">
          <strong>System X</strong>
          <span className="muted">attention-guided multi-label image classification</span>
        </div>
        <nav>
          {steps.map((s) => (
            <button key={s.id} className={`tab ${tab === s.id ? 'active' : ''}`} disabled={!s.enabled} onClick={() => setTab(s.id)} title={s.hint}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="role-switch" title="Two people work in this system: the domain expert (human_1) and the ML reviewer (human_2)">
          <span className="muted">Acting as</span>
          {(['human_1', 'human_2'] as Role[]).map((r) => (
            <button key={r} className={role === r ? 'on' : ''} onClick={() => setRole(r)}>
              {ROLE_NAMES[r]}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}
      {job && (
        <div className={`job ${job.status}`}>
          <div className="job-head">
            <span>{job.status === 'running' ? '⏳' : job.status === 'done' ? '✓' : '✗'} {job.message}</span>
            <span className="progress"><span style={{ width: `${job.progress * 100}%` }} /></span>
          </div>
          {job.history.length > 1 && <LossChart history={job.history} width={360} height={110} />}
        </div>
      )}
      <main>
        {tab === 'dataset' && <DatasetView ctx={ctx} onNext={() => setTab('train')} />}
        {tab === 'train' && <TrainView ctx={ctx} onTrained={() => setTab('refine')} />}
        {tab === 'refine' && <RoundView ctx={ctx} onRetrainSetup={() => setTab('train')} />}
      </main>
    </div>
  );
}
