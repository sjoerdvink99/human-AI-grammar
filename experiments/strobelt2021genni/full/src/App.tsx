import { useCallback, useEffect, useRef, useState } from 'react';
import { DATASET, type Row } from '../shared/dataset.ts';
import { emptyGraph, mergeSequence, type ConstraintGraph } from '../shared/constraints.ts';
import type { Example, Generation } from '../shared/types.ts';
import * as api from './api.ts';
import { DatasetTable } from './components/DatasetTable.tsx';
import { ExamplePanel } from './components/ExamplePanel.tsx';
import { GraphEditor, type GraphVersion } from './components/GraphEditor.tsx';
import { ForecastPanel, type ForecastRound } from './components/ForecastPanel.tsx';
import { RangePanel } from './components/RangePanel.tsx';
import { ExportPanel } from './components/ExportPanel.tsx';
import { Legend } from './components/StateText.tsx';

type Tab = 'inspect' | 'forecast' | 'range' | 'export';
const TABS: [Tab, string][] = [
  ['inspect', '1–3 · Inspect & examples'],
  ['forecast', '5 · Forecast'],
  ['range', '6 · Range forecast'],
  ['export', '7 · Export'],
];

const STORE = 'system-x-state-v1';
interface Saved {
  examples: Example[];
  versions: GraphVersion[];
  current: number;
}
function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? '');
    if (s.versions?.length) return s;
  } catch {
    /* ignore */
  }
  return { examples: [], versions: [{ graph: emptyGraph(), label: 'empty (unconstrained)', source: 'init' }], current: 0 };
}

export default function App() {
  const dataset: Row[] = DATASET; // dataset_1
  const saved = useRef(load()).current;
  const [tab, setTab] = useState<Tab>('inspect');

  // input_1, generated_text_1 + generated_states_1
  const [input, setInput] = useState<Row | null>(null);
  const [generated, setGenerated] = useState<Generation | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const genSeq = useRef(0);

  // selected examples and constraint_graph versions
  const [examples, setExamples] = useState<Example[]>(saved.examples);
  const [versions, setVersions] = useState<GraphVersion[]>(saved.versions);
  const [current, setCurrent] = useState(saved.current);
  const graph: ConstraintGraph = versions[current].graph;

  const [rounds, setRounds] = useState<ForecastRound[]>([]);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify({ examples, versions, current }));
  }, [examples, versions, current]);

  /** Process 1: [human select] → [model_1 generate]~ (free generation). */
  const selectRecord = useCallback(async (row: Row) => {
    setInput(row);
    setTab('inspect');
    setGenerated(null);
    setGenError('');
    setGenerating(true);
    const my = ++genSeq.current;
    try {
      const g = await api.generate(row, null);
      if (my === genSeq.current) setGenerated(g);
    } catch (e) {
      if (my === genSeq.current) setGenError((e as Error).message);
    } finally {
      if (my === genSeq.current) setGenerating(false);
    }
  }, []);

  /** Push a new graph version (consecutive visual edits are coalesced into one version). */
  const commitGraph = useCallback(
    (g: ConstraintGraph, source: GraphVersion['source'], label: string) => {
      const base = versions.slice(0, current + 1);
      const last = base[base.length - 1];
      const next =
        source === 'visual' && last.source === 'visual'
          ? [...base.slice(0, -1), { graph: g, label: 'visual edits', source }]
          : [...base, { graph: g, label, source }];
      setVersions(next);
      setCurrent(next.length - 1);
    },
    [versions, current],
  );

  /** Processes 2 and 3: [human select] example → [tool compose] constraint graph. */
  const addExample = (e: Example) => {
    setExamples((xs) => [...xs, e]);
    const merged = mergeSequence(graph, e.states);
    commitGraph(merged, e.source === 'manual' ? 'example' : 'alternative', `${e.source === 'manual' ? 'example' : 'alternative'} from record #${e.input.id}`);
  };

  const revert = (i: number) => commitGraph(versions[i].graph, 'revert', `reverted to v${i + 1}`);

  const reset = () => {
    if (!confirm('Clear all examples and constraint graph versions?')) return;
    setExamples([]);
    setVersions([{ graph: emptyGraph(), label: 'empty (unconstrained)', source: 'init' }]);
    setCurrent(0);
    setRounds([]);
  };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">collaborative control of data-to-text generation with constraint graphs</span>
        <button className="link right" onClick={reset}>reset session</button>
      </header>
      <main>
        <aside className="left">
          <h3>Dataset <span className="muted small">{dataset.length} records · click to select</span></h3>
          <DatasetTable rows={dataset} selected={input?.id} onSelect={selectRecord} />
          <details>
            <summary>Control states</summary>
            <Legend />
          </details>
        </aside>
        <section className="center">
          <nav className="tabs">
            {TABS.map(([t, label]) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {label}
              </button>
            ))}
          </nav>
          {tab === 'inspect' &&
            (input ? (
              <ExamplePanel
                input={input}
                generated={generated}
                generating={generating}
                genError={genError}
                onRegenerate={() => selectRecord(input)}
                graph={graph}
                examples={examples}
                onAddExample={addExample}
              />
            ) : (
              <p className="muted pad">Select a record from the dataset to see what the model generates for it.</p>
            ))}
          {tab === 'forecast' && <ForecastPanel dataset={dataset} graph={graph} version={current + 1} rounds={rounds} setRounds={setRounds} />}
          {tab === 'range' && <RangePanel base={input ?? dataset[0]} graph={graph} />}
          {tab === 'export' && <ExportPanel graph={graph} />}
        </section>
        <aside className="right">
          <GraphEditor versions={versions} current={current} onEdit={commitGraph} onRevert={revert} />
        </aside>
      </main>
    </div>
  );
}
