// Process 4: human specify r17 → model generate r18* → human select r19 → tool compose r8_2.
import { useState } from 'react';
import type { CandidateStep } from '../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { insertStep } from '../lib/graph.ts';
import { currentR6, usePlan } from '../state.ts';

export function AddStep() {
  const { state, update } = usePlan();
  const { busy, error, run } = useAction();
  const [r18, setR18] = useState<CandidateStep[]>([]);
  const [r19, setR19] = useState<number | null>(null);
  const r8 = state.r8!;

  const generate = () =>
    run('Generating candidate steps', async () => {
      setR18([]);
      setR19(null);
      setR18(await api<CandidateStep[]>('candidate-steps', { graph: r8, r6: currentR6(state), r17: state.r17 }));
    });

  const insert = () => {
    if (r19 === null) return;
    const c = r18[r19];
    const { graph, nodeId } = insertStep(r8, c);
    update((s) => ({ r8: graph, r6: [...s.r6.slice(0, -1), { ...currentR6(s), [nodeId]: c.instruction }], r17: '' }));
    setR18([]);
    setR19(null);
  };

  return (
    <section className="panel">
      <h2>Add a step <span className="id">r17 → r18*</span></h2>
      <textarea rows={2} placeholder="Describe the step you want to add, e.g. remove orders with a 20% discount" value={state.r17} onChange={(e) => update({ r17: e.target.value })} />
      <div className="row">
        <button disabled={!state.r17.trim() || !!busy} onClick={generate}>{r18.length ? 'Regenerate candidates' : 'Propose candidates'}</button>
      </div>
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}
      {r18.length > 0 && (
        <>
          <div className="cards">
            {r18.map((c, i) => (
              <button key={i} className={`card ${r19 === i ? 'selected' : ''}`} onClick={() => setR19(i)}>
                <b>{c.title}</b>
                <div>{c.instruction}</div>
                <div className="muted small">after: {c.depends_on.join(', ') || '(start)'}</div>
                <div className="muted small"><i>{c.rationale}</i></div>
              </button>
            ))}
          </div>
          <button className="primary" disabled={r19 === null} onClick={insert}>Insert selected step</button>
        </>
      )}
    </section>
  );
}
