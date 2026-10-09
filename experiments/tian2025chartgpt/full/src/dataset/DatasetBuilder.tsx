// Process 5: construct the abstract utterance dataset (human_1 + model_2 + tool_1).
import { useEffect, useMemo, useState } from 'react';
import type { Table, Triplet } from '../../shared/types.ts';
import { getJSON, postJSON } from '../api.ts';
import { VegaChart } from '../components/VegaChart.tsx';

type Judgment = 'consistent' | 'inconsistent';

export function DatasetBuilder({ tables, onDataset }: { tables: Table[]; onDataset: (d: Triplet[]) => void }) {
  const [nvbench, setNvbench] = useState<Triplet[]>([]); // nvbench_triplets_1
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sampled, setSampled] = useState<Triplet[] | null>(null); // sampled_triplets_1
  const [prompt1, setPrompt1] = useState(''); // abstraction_prompt_1
  const [abstract1, setAbstract1] = useState<Triplet[] | null>(null); // abstract_triplets_1
  const [feedback, setFeedback] = useState(''); // phrasing_feedback_1
  const [prompt2, setPrompt2] = useState<string | null>(null); // abstraction_prompt_2
  const [additional, setAdditional] = useState<Triplet[] | null>(null); // additional_abstract_triplets_1
  const [combined, setCombined] = useState<Triplet[] | null>(null); // combined_abstract_triplets_1
  const [judgments, setJudgments] = useState<Record<string, Judgment>>({}); // consistency_judgments_1
  const [dataset, setDataset] = useState<Triplet[] | null>(null); // dataset_1
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rowsFor = useMemo(() => Object.fromEntries(tables.map((t) => [t.id, t.rows])), [tables]);
  const byId = useMemo(() => Object.fromEntries(nvbench.map((t) => [t.id, t])), [nvbench]);

  useEffect(() => {
    getJSON<{ triplets: Triplet[]; defaultPrompt: string }>('/api/nvbench').then((r) => {
      setNvbench(r.triplets);
      setPrompt1(r.defaultPrompt);
    });
  }, []);

  async function run<T>(label: string, f: () => Promise<T>) {
    setBusy(label);
    setError(null);
    try {
      return await f();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  const resetAfter = (stage: number) => {
    if (stage <= 1) setAbstract1(null);
    if (stage <= 2) {
      setPrompt2(null);
      setAdditional(null);
      setFeedback('');
    }
    if (stage <= 3) setAdditional(null);
    if (stage <= 4) {
      setCombined(null);
      setJudgments({});
      setDataset(null);
    }
  };

  // human_1 select: nvbench_triplets_1 → sampled_triplets_1
  function sampleRandom(n: number) {
    const ids = [...nvbench].sort(() => Math.random() - 0.5).slice(0, n).map((t) => t.id);
    setChecked(new Set(ids));
  }

  // model_2 generate~ (round 1 and round 2)
  const generate = (round: 1 | 2) =>
    run(`model_2 is rewriting ${sampled!.length} utterances…`, async () => {
      const r = await postJSON<{ triplets: Triplet[] }>('/api/dataset/abstract', { triplets: sampled, prompt: round === 1 ? prompt1 : prompt2, round });
      if (round === 1) {
        resetAfter(2);
        setAbstract1(r.triplets);
        setPrompt2(prompt1);
      } else {
        resetAfter(4);
        setAdditional(r.triplets);
      }
    });

  // tool_1 compose → combined_abstract_triplets_1
  const combine = () =>
    run('Combining…', async () => {
      const r = await postJSON<{ combined: Triplet[] }>('/api/dataset/combine', { first: abstract1, additional });
      setCombined(r.combined);
      setJudgments({});
    });

  // human_1 select (verified) + tool_1 compose → dataset_1
  const compose = () =>
    run('Composing dataset…', async () => {
      const verified = combined!.filter((t) => judgments[t.id] === 'consistent'); // verified_abstract_triplets_1
      const r = await postJSON<{ dataset: Triplet[] }>('/api/dataset/compose', { verified, sampled });
      setDataset(r.dataset);
      onDataset(r.dataset);
    });

  const judgedAll = combined && combined.every((t) => judgments[t.id]);

  return (
    <div className="wizard">
      <Stage n={1} title="Sample nvBench-style triplets" actor="human_1 select" done={!!sampled}>
        <div className="row">
          <button className="small secondary" onClick={() => sampleRandom(8)}>
            Random 8
          </button>
          <button className="small secondary" onClick={() => setChecked(new Set(nvbench.map((t) => t.id)))}>
            All
          </button>
          <button className="small secondary" onClick={() => setChecked(new Set())}>
            None
          </button>
          <span className="muted small">{checked.size} of {nvbench.length} selected</span>
        </div>
        <div className="triplet-list">
          {nvbench.map((t) => (
            <label key={t.id} className={`triplet ${checked.has(t.id) ? 'on' : ''}`}>
              <input
                type="checkbox"
                checked={checked.has(t.id)}
                onChange={(e) => {
                  const s = new Set(checked);
                  e.target.checked ? s.add(t.id) : s.delete(t.id);
                  setChecked(s);
                }}
              />
              <span className="tag">{t.tableId}</span>
              <span>{t.utterance}</span>
            </label>
          ))}
        </div>
        <button
          className="primary"
          disabled={checked.size === 0}
          onClick={() => {
            setSampled(nvbench.filter((t) => checked.has(t.id)));
            resetAfter(1);
          }}
        >
          Use {checked.size} sampled triplets
        </button>
      </Stage>

      {sampled && (
        <Stage n={2} title="Write the abstraction prompt and generate" actor="human_1 specify → model_2 generate" done={!!abstract1}>
          <textarea rows={5} value={prompt1} onChange={(e) => setPrompt1(e.target.value)} />
          <button className="primary" disabled={!!busy || !prompt1.trim()} onClick={() => generate(1)}>
            Generate abstract utterances
          </button>
        </Stage>
      )}

      {abstract1 && prompt2 !== null && (
        <Stage n={3} title="Review the phrasing and revise the prompt" actor="human_1 evaluate → human_1 modify → model_2 generate" done={!!additional}>
          <Comparison items={abstract1} byId={byId} />
          <div className="two-col">
            <div>
              <div className="field-label">Phrasing feedback (your notes)</div>
              <textarea rows={5} value={feedback} placeholder="e.g. still mentions chart types; too close to column names; some lose the filter…" onChange={(e) => setFeedback(e.target.value)} />
            </div>
            <div>
              <div className="field-label">Revised abstraction prompt</div>
              <textarea rows={5} value={prompt2} onChange={(e) => setPrompt2(e.target.value)} />
            </div>
          </div>
          <button className="primary" disabled={!!busy || !prompt2.trim() || !feedback.trim()} onClick={() => generate(2)}>
            Generate additional utterances with the revised prompt
          </button>
          {!feedback.trim() && <span className="muted small"> Write feedback on the phrasing first.</span>}
        </Stage>
      )}

      {additional && (
        <Stage n={4} title="Combine both rounds" actor="tool_1 compose" done={!!combined}>
          <Comparison items={additional} byId={byId} />
          <button className="primary" disabled={!!busy} onClick={combine}>
            Combine {abstract1!.length} + {additional.length} abstract triplets
          </button>
        </Stage>
      )}

      {combined && (
        <Stage n={5} title="Check each utterance against its chart" actor="human_1 evaluate → human_1 select → tool_1 compose" done={!!dataset}>
          <div className="row">
            <span className="muted small">
              {Object.values(judgments).filter((j) => j === 'consistent').length} consistent · {Object.values(judgments).filter((j) => j === 'inconsistent').length} inconsistent · {combined.length - Object.keys(judgments).length} unjudged
            </span>
            <button className="small secondary" onClick={() => setJudgments(Object.fromEntries(combined.map((t) => [t.id, judgments[t.id] ?? 'consistent'])))}>
              Mark remaining consistent
            </button>
          </div>
          <div className="judge-grid">
            {combined.map((t) => (
              <div key={t.id} className={`judge ${judgments[t.id] ?? ''}`}>
                <VegaChart spec={t.spec} rows={rowsFor[t.tableId] ?? []} width={220} height={130} />
                <div className="utt">“{t.utterance}”</div>
                <div className="muted small">original: {byId[t.abstractOf!]?.utterance}</div>
                <div className="segmented">
                  <button className={judgments[t.id] === 'consistent' ? 'on ok' : ''} onClick={() => setJudgments({ ...judgments, [t.id]: 'consistent' })}>
                    ✓ Consistent
                  </button>
                  <button className={judgments[t.id] === 'inconsistent' ? 'on bad' : ''} onClick={() => setJudgments({ ...judgments, [t.id]: 'inconsistent' })}>
                    ✗ Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button className="primary" disabled={!!busy || !judgedAll} onClick={compose}>
            Keep consistent ones and compose dataset
          </button>
          {dataset && (
            <div className="success">
              Dataset saved: {dataset.length} triplets ({sampled!.length} original + {dataset.length - sampled!.length} abstract). Continue with stepwise supervision below.
            </div>
          )}
        </Stage>
      )}

      {busy && <div className="spinner">{busy}</div>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

function Comparison({ items, byId }: { items: Triplet[]; byId: Record<string, Triplet> }) {
  return (
    <table className="compare">
      <thead>
        <tr>
          <th>Original utterance</th>
          <th>Generated abstract utterance</th>
        </tr>
      </thead>
      <tbody>
        {items.map((t) => (
          <tr key={t.id}>
            <td className="muted">{byId[t.abstractOf!]?.utterance}</td>
            <td>{t.utterance}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Stage({ n, title, actor, done, children }: { n: number; title: string; actor: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className={`stage ${done ? 'done' : ''}`}>
      <div className="stage-head">
        <span className="stage-n">{done ? '✓' : n}</span>
        <h3>{title}</h3>
        <span className="actor">{actor}</span>
      </div>
      <div className="stage-body">{children}</div>
    </section>
  );
}
