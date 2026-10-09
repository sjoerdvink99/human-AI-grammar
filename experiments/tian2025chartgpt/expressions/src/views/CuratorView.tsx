// Process 5: nvBench triplets -> sample -> abstraction prompt -> model_2 abstracts -> feedback -> revised prompt
// -> more abstracts -> combine -> consistency judgments -> verified -> dataset.
import { useEffect, useState } from 'react';
import type { Consistency, Triplet } from '../../shared/types.ts';
import { getJson, postJson } from '../api.ts';

export function CuratorView({ onGoTrain }: { onGoTrain: () => void }) {
  const [nvbenchTriplets, setNvbench] = useState<Triplet[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sampledTriplets, setSampled] = useState<Triplet[] | null>(null);
  const [abstractionPrompt1, setPrompt1] = useState('');
  const [perTriplet, setPerTriplet] = useState(2);
  const [abstractTriplets, setAbstract] = useState<Triplet[] | null>(null);
  const [phrasingFeedback, setFeedback] = useState('');
  const [abstractionPrompt2, setPrompt2] = useState<string | null>(null);
  const [additional, setAdditional] = useState<Triplet[] | null>(null);
  const [combined, setCombined] = useState<Triplet[] | null>(null);
  const [judgments, setJudgments] = useState<Record<string, Consistency>>({});
  const [dataset, setDataset] = useState<Triplet[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJson<{ triplets: Triplet[]; defaultPrompt: string }>('/api/curate/triplets').then((r) => {
      setNvbench(r.triplets);
      setPrompt1(r.defaultPrompt);
    });
  }, []);

  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    setSampled(null);
    setAbstract(null);
    setFeedback('');
    setPrompt2(null);
    setAdditional(null);
    setCombined(null);
    setJudgments({});
    setDataset(null);
  };

  // human_1 select
  const confirmSample = () => {
    reset();
    setSampled(nvbenchTriplets.filter((t) => picked.has(t.id)));
  };

  // model_2 generate~ (first round)
  const generate1 = () =>
    guard('Generating abstract utterances…', async () => {
      const r = await postJson<{ triplets: Triplet[] }>('/api/curate/abstract', { sampled: sampledTriplets, prompt: abstractionPrompt1, perTriplet });
      setAbstract(r.triplets);
      setAdditional(null);
      setCombined(null);
    });

  // human_1 modify: abstraction_prompt_1 -> abstraction_prompt_2 (prefilled with the feedback, editable)
  const startRevision = () => setPrompt2(`${abstractionPrompt1}\n\nFeedback on earlier outputs (fix these issues):\n${phrasingFeedback.trim()}`);

  // model_2 generate~ (additional) then tool_1 compose (combine)
  const generate2 = () =>
    guard('Generating additional abstract utterances…', async () => {
      const r = await postJson<{ triplets: Triplet[] }>('/api/curate/abstract', { sampled: sampledTriplets, prompt: abstractionPrompt2, perTriplet, avoid: abstractTriplets });
      setAdditional(r.triplets);
      const c = await postJson<{ triplets: Triplet[] }>('/api/curate/combine', { a: abstractTriplets, b: r.triplets });
      setCombined(c.triplets);
      setJudgments({});
    });

  // human_1 select verified -> tool_1 compose dataset
  const saveDataset = () =>
    guard('Saving dataset…', async () => {
      const verified = (combined ?? []).filter((t) => judgments[t.id] === 'consistent');
      const r = await postJson<{ dataset: Triplet[] }>('/api/curate/dataset', { sampled: sampledTriplets, verified });
      setDataset(r.dataset);
    });

  const bySource = (list: Triplet[]) => {
    const m = new Map<string, Triplet[]>();
    for (const t of list) m.set(t.sourceId ?? t.id, [...(m.get(t.sourceId ?? t.id) ?? []), t]);
    return m;
  };
  const judged = combined ? combined.filter((t) => judgments[t.id]).length : 0;

  return (
    <main className="curate">
      <div className="curate-cols">
        <section className="card">
          <h3>1 · Sample triplets</h3>
          <p className="muted small">nvBench-style (utterance, table, visualization query) triplets. Pick the ones to abstract.</p>
          <div className="row">
            <button className="ghost" onClick={() => setPicked(new Set([...nvbenchTriplets].sort(() => Math.random() - 0.5).slice(0, 5).map((t) => t.id)))}>
              Random 5
            </button>
            <button className="ghost" onClick={() => setPicked(new Set(nvbenchTriplets.map((t) => t.id)))}>
              All
            </button>
            <button className="ghost" onClick={() => setPicked(new Set())}>
              None
            </button>
          </div>
          <ul className="triplets">
            {nvbenchTriplets.map((t) => (
              <li key={t.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.has(t.id)}
                    onChange={(e) => {
                      const s = new Set(picked);
                      if (e.target.checked) s.add(t.id);
                      else s.delete(t.id);
                      setPicked(s);
                    }}
                  />
                  <span>
                    {t.utterance}
                    <br />
                    <code className="small muted">{t.vql}</code>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button className="primary" disabled={!picked.size} onClick={confirmSample}>
            Use {picked.size} selected
          </button>
        </section>

        <section className="card">
          <h3>2 · Abstract with the model</h3>
          {!sampledTriplets ? (
            <p className="muted">Select a sample first.</p>
          ) : (
            <>
              <label className="label">Abstraction prompt</label>
              <textarea rows={7} value={abstractionPrompt1} disabled={!!abstractionPrompt2} onChange={(e) => setPrompt1(e.target.value)} />
              <div className="row">
                <label className="small">
                  versions per triplet{' '}
                  <input type="number" min={1} max={5} value={perTriplet} onChange={(e) => setPerTriplet(Number(e.target.value))} style={{ width: 50 }} />
                </label>
                <button className="primary" disabled={!!busy || !!abstractionPrompt2} onClick={generate1}>
                  {abstractTriplets ? 'Regenerate' : 'Generate'}
                </button>
              </div>
              {abstractTriplets && (
                <>
                  <div className="label">Abstract utterances</div>
                  <SourceList sampled={sampledTriplets} groups={bySource(abstractTriplets)} />
                  <label className="label">Phrasing feedback</label>
                  <textarea
                    rows={3}
                    placeholder="What is wrong with the phrasing? e.g. too close to the original, still names columns, drops the filter…"
                    value={phrasingFeedback}
                    disabled={!!abstractionPrompt2}
                    onChange={(e) => setFeedback(e.target.value)}
                  />
                  {!abstractionPrompt2 ? (
                    <button disabled={!phrasingFeedback.trim()} onClick={startRevision}>
                      Revise the prompt with this feedback
                    </button>
                  ) : (
                    <>
                      <label className="label">Revised prompt</label>
                      <textarea rows={8} value={abstractionPrompt2} onChange={(e) => setPrompt2(e.target.value)} />
                      <button className="primary" disabled={!!busy} onClick={generate2}>
                        {additional ? 'Generate more again' : 'Generate additional utterances'}
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </section>

        <section className="card">
          <h3>3 · Verify consistency</h3>
          {!combined ? (
            <p className="muted">Combined utterances appear here after the second generation.</p>
          ) : (
            <>
              <p className="muted small">
                Does each utterance still ask for exactly the chart its query describes? {judged}/{combined.length} judged.
              </p>
              <div className="row">
                <button className="ghost" onClick={() => setJudgments(Object.fromEntries(combined.map((t) => [t.id, 'consistent' as const])))}>
                  Mark all consistent
                </button>
              </div>
              <ul className="judge">
                {combined.map((t) => (
                  <li key={t.id} className={judgments[t.id] ?? ''}>
                    <div>{t.utterance}</div>
                    <code className="small muted">{t.vql}</code>
                    <div className="segmented">
                      {(['consistent', 'inconsistent'] as const).map((j) => (
                        <button key={j} className={judgments[t.id] === j ? 'active' : ''} onClick={() => setJudgments({ ...judgments, [t.id]: j })}>
                          {j === 'consistent' ? '✓ consistent' : '✗ inconsistent'}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              <button className="primary" disabled={!!busy || !combined.some((t) => judgments[t.id] === 'consistent')} onClick={saveDataset}>
                Keep consistent ones & save dataset
              </button>
              {dataset && (
                <div className="ok">
                  Saved dataset with {dataset.length} triplets ({dataset.filter((t) => t.origin === 'abstract').length} abstract).{' '}
                  <button className="link" onClick={onGoTrain}>
                    Train the model →
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {busy && <div className="toast">{busy}</div>}
      {error && <div className="toast error">{error}</div>}
    </main>
  );
}

function SourceList({ sampled, groups }: { sampled: Triplet[]; groups: Map<string, Triplet[]> }) {
  return (
    <ul className="abstracts">
      {sampled.map((s) => (
        <li key={s.id}>
          <div className="small muted">{s.utterance}</div>
          {(groups.get(s.id) ?? []).map((a) => (
            <div key={a.id}>→ {a.utterance}</div>
          ))}
        </li>
      ))}
    </ul>
  );
}
