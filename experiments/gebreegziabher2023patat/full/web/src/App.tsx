import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { AppState, Group, GroupMode, ItemFilter, RankingStrategy } from './types';
import { CodebookPanel } from './CodebookPanel';
import { ReviewList } from './ReviewList';
import { PatternPanel } from './PatternPanel';
import { ExploreBar } from './ExploreBar';

export type Run = <T>(label: string, fn: () => Promise<T & { state: AppState }>) => Promise<(T & { state: AppState }) | undefined>;

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeCodeId, setActiveCodeId] = useState<string | null>(null);
  // exploration state (processes 6, 8–11)
  const [groupMode, setGroupMode] = useState<GroupMode>('none');
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [ranking, setRanking] = useState<{ codeId: string; strategy: RankingStrategy; ranked: string[]; probs: Record<string, number> } | null>(null);
  const [filter, setFilter] = useState<ItemFilter | null>(null);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<'all' | 'unannotated' | 'recommended'>('all');

  const run: Run = useCallback(async (label, fn) => {
    setBusy(label);
    setError(null);
    try {
      const out = await fn();
      setState(out.state);
      return out;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => { run('Loading', () => api('/state')); }, [run]);

  useEffect(() => {
    if (!state) return;
    const ids = state.codebook.codes.map((c) => c.id);
    if (!activeCodeId || !ids.includes(activeCodeId)) setActiveCodeId(ids[0] ?? null);
  }, [state, activeCodeId]);

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(null), 4000); };

  const prevRound = useRef<number | null>(null);
  useEffect(() => {
    if (!state) return;
    if (prevRound.current !== null && state.model.round > prevRound.current && state.model.trigger === 'auto')
      flash(`Retrained automatically after ${state.retrainEvery} new annotations (round ${state.model.round}).`);
    prevRound.current = state.model.round;
  }, [state]);

  if (!state) return <div className="loading">{error ? `Error: ${error}` : 'Loading…'}</div>;

  const loadDataset = async (file?: File) => {
    if (state.reviews.length && !confirm('Loading a dataset starts a new project and discards the current codebook and annotations. Continue?')) return;
    const fd = new FormData();
    if (file) fd.append('file', file);
    await run('Loading dataset', () => api('/dataset', fd));
    setGroups(null); setGroupMode('none'); setRanking(null); setFilter(null);
  };

  const m = state.model;
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System X <span className="sub">pattern-based qualitative coding</span></div>
        <div className="dataset">
          {state.datasetName ? <span>{state.datasetName} · {state.reviews.length} items · {state.reviews.filter((r) => r.annotations.length).length} coded</span> : <span>No dataset</span>}
          <button onClick={() => loadDataset()}>Load sample</button>
          <label className="button">Upload CSV/TXT<input type="file" accept=".csv,.txt" hidden onChange={(e) => e.target.files?.[0] && loadDataset(e.target.files[0])} /></label>
        </div>
        <div className="modelstatus">
          <span title="Pattern learning rounds">
            {m.round ? <>Round {m.round} · {m.trigger}</> : 'Not trained yet'} · {state.sinceTrain}/{state.retrainEvery} new annotations until retrain
          </span>
          <button className="primary" disabled={!!busy || !state.codebook.codes.length} onClick={() => run('Learning patterns', () => api('/train', {}))}>Retrain now</button>
        </div>
      </header>
      {(busy || error || notice) && (
        <div className={`statusbar ${error ? 'error' : ''}`}>
          {busy && <span className="spinner" />} {busy ? `${busy}…` : error ?? notice}
          {error && <button className="link" onClick={() => setError(null)}>dismiss</button>}
        </div>
      )}
      {!state.reviews.length ? (
        <div className="empty">
          <h2>Start by loading a dataset of short text items</h2>
          <p>Use the bundled sample of restaurant reviews, or upload a CSV (a <code>text</code> column) or a TXT file (one item per line).</p>
          <button className="primary" onClick={() => loadDataset()}>Load sample reviews</button>
        </div>
      ) : (
        <main className="columns">
          <CodebookPanel state={state} run={run} activeCodeId={activeCodeId} setActiveCodeId={setActiveCodeId} busy={!!busy} />
          <section className="center">
            <ExploreBar
              state={state} run={run} busy={!!busy} activeCodeId={activeCodeId}
              groupMode={groupMode} setGroupMode={setGroupMode} setGroups={setGroups}
              ranking={ranking} setRanking={setRanking}
              filter={filter} setFilter={setFilter}
              search={search} setSearch={setSearch} show={show} setShow={setShow}
            />
            <ReviewList
              state={state} run={run} activeCodeId={activeCodeId}
              groups={groupMode === 'none' ? null : groups} ranking={ranking} filter={filter} search={search} show={show}
            />
          </section>
          <PatternPanel state={state} run={run} activeCodeId={activeCodeId} setFilter={setFilter} busy={!!busy} />
        </main>
      )}
    </div>
  );
}
