import { useCallback, useMemo, useState } from 'react';
import MapPlot from './MapPlot';
import { api } from './api';
import { applyFilter } from './filter';
import {
  ClusterPanel, ConceptPanel, DataPanel, FilterPanel, InterpolatePanel, LLMPanel, ResultsPanel,
} from './panels';
import type { Concept, Filter, OutputKind, OutputRound, Pos } from './types';

const TABS = ['Data', 'Clusters', 'Filter', 'Concepts', 'Interpolate', 'LLM', 'Results'] as const;
type Tab = (typeof TABS)[number];

export interface AppCtx {
  dataset: string[];
  positions: Pos[];
  clusterIds: number[];
  categoryLabels: string[];
  selected: number | null;
  concepts: Concept[];
  rounds: OutputRound[];
  setRounds: React.Dispatch<React.SetStateAction<OutputRound[]>>;
  addRound: (r: { kind: OutputKind; sourceIndex: number; description: string; sentences: string[]; inverted?: { text: string; similarity: number }[] }) => Promise<void>;
  run: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>;
  busy: string | null;
}

let roundId = 1;

export default function App() {
  const [tab, setTab] = useState<Tab>('Data');
  const [dataset, setDataset] = useState<string[]>([]);
  const [positions, setPositions] = useState<Pos[]>([]);
  const [embedBackend, setEmbedBackend] = useState('');
  const [clusterIds, setClusterIds] = useState<number[]>([]);
  const [categoryLabels, setCategoryLabels] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>({ text: '', regex: false, clusters: [] });
  const [selected, setSelected] = useState<number | null>(null);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [rounds, setRounds] = useState<OutputRound[]>([]);
  const [pickTarget, setPickTarget] = useState(false);
  const [target, setTarget] = useState<Pos | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => applyFilter(dataset, clusterIds, filter), [dataset, clusterIds, filter]);

  const run = useCallback(async <T,>(label: string, fn: () => Promise<T>) => {
    setBusy(label); setError(null);
    try { return await fn(); } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(null); }
  }, []);

  // processes 8–10: project outputs onto the existing map and compose the result plot
  const addRound: AppCtx['addRound'] = useCallback(async ({ kind, sourceIndex, description, sentences, inverted }) => {
    const { positions: pos } = await api<{ positions: Pos[] }>('/project', { sentences });
    const r: OutputRound = {
      id: roundId++, kind, sourceIndex, description, inverted, visible: true,
      items: sentences.map((text, i) => ({ text, original: text, pos: pos[i], kept: true })),
    };
    setRounds((rs) => [...rs.map((o) => (o.kind === kind ? { ...o, visible: false } : o)), r]);
  }, []);

  const loadDataset = async (sentences: string[]) => {
    const r = await run('Embedding and laying out the dataset…', () =>
      api<{ dataset: string[]; positions: Pos[]; embedBackend: string }>('/dataset', { sentences }));
    if (!r) return;
    setDataset(r.dataset); setPositions(r.positions); setEmbedBackend(r.embedBackend);
    setClusterIds([]); setCategoryLabels([]); setSelected(null); setRounds([]); setTarget(null);
    setFilter({ text: '', regex: false, clusters: [] });
  };

  const ctx: AppCtx = { dataset, positions, clusterIds, categoryLabels, selected, concepts, rounds, setRounds, addRound, run, busy };

  return (
    <div className="app">
      <header>
        <strong>System X</strong>
        <span className="muted">
          {dataset.length ? `${dataset.length} sentences · embeddings: ${embedBackend}` : 'no dataset loaded'}
        </span>
        {busy && <span className="busy"><span className="spinner" />{busy}</span>}
      </header>
      <main>
        <section className="map-area">
          {dataset.length ? (
            <MapPlot dataset={dataset} positions={positions} clusterIds={clusterIds} categoryLabels={categoryLabels}
              filtered={filtered} selected={selected} onSelect={(i) => setSelected(i)}
              pickTarget={pickTarget} target={target}
              onTarget={(p) => { setTarget(p); setPickTarget(false); }}
              rounds={rounds} />
          ) : (
            <div className="empty">Load a dataset in the <b>Data</b> tab to build the map.</div>
          )}
        </section>
        <aside>
          <div className="selected-card">
            <div className="muted small">Selected sentence</div>
            {selected !== null ? <div>{dataset[selected]}</div> : <div className="muted">Click a point on the map.</div>}
          </div>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
                {t}{t === 'Results' && rounds.length ? ` (${rounds.length})` : ''}
              </button>
            ))}
          </nav>
          {error && <div className="error" onClick={() => setError(null)}>{error}</div>}
          <div className="panel">
            <div hidden={tab !== 'Data'}><DataPanel onLoad={loadDataset} busy={!!busy} /></div>
            <div hidden={tab !== 'Clusters'}><ClusterPanel ctx={ctx} onClusters={(ids, labels) => { setClusterIds(ids); setCategoryLabels(labels); }} /></div>
            <div hidden={tab !== 'Filter'}><FilterPanel ctx={ctx} filter={filter} setFilter={setFilter} filtered={filtered} onSelect={setSelected} /></div>
            <div hidden={tab !== 'Concepts'}><ConceptPanel ctx={ctx} setConcepts={setConcepts} /></div>
            <div hidden={tab !== 'Interpolate'}><InterpolatePanel ctx={ctx} target={target} pickTarget={pickTarget} setPickTarget={setPickTarget} /></div>
            <div hidden={tab !== 'LLM'}><LLMPanel ctx={ctx} active={tab === 'LLM'} /></div>
            <div hidden={tab !== 'Results'}><ResultsPanel ctx={ctx} /></div>
          </div>
        </aside>
      </main>
    </div>
  );
}
