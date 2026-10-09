// Process 1 (request → goal → spec → verdict → decomposition) and Process 5 (revise goal → step suggestions r20*).
import { useEffect, useState } from 'react';
import type { DecomposeOutput, Spec } from '../../shared/types.ts';
import { api, schemaLine, useAction } from '../lib/api.ts';
import { evaluateSpec } from '../lib/tools.ts';
import { proposalGraph } from '../lib/graph.ts';
import { currentR6, last, usePlan } from '../state.ts';

export function GoalPanel() {
  const { state, update, reset } = usePlan();
  const { busy, error, run } = useAction();
  const goal = last(state.r2) ?? '';
  const [goalDraft, setGoalDraft] = useState(goal);
  useEffect(() => setGoalDraft(goal), [goal]);

  /** P1 chain: model expand → model translate → tool evaluate → model decompose. Stops at the human select step. */
  const plan = () =>
    run('Planning', async () => {
      const r1 = state.dataset ? `${state.r1.trim()}\n\n${schemaLine(state.dataset)}` : state.r1.trim();
      update({ r2: [], r3: null, r4: null, proposal: null, r6: [], r8: null, r20: [], steps: {}, selectedStep: null });
      const r2 = await runStep('Expanding request into a goal', () => api<string>('expand', { r1 }));
      update({ r2: [r2] });
      const r3 = await runStep('Translating goal into a specification', () => api<Spec>('translate-spec', { r2 }));
      update({ r3 });
      const r4 = evaluateSpec(r3);
      update({ r4 });
      await decompose(r2, r3, r4);
    });
  const decompose = async (r2: string, r3: Spec, r4: ReturnType<typeof evaluateSpec>) => {
    const d = await runStep('Decomposing into steps', () => api<DecomposeOutput>('decompose', { r2, r3, r4 }));
    update({ proposal: { r5: proposalGraph(d, r3.dataset_columns.length ? r3.dataset_columns : state.dataset?.columns ?? []), decomposition: d } });
  };
  const [stage, setStage] = useState<string | null>(null);
  const runStep = async <T,>(label: string, fn: () => Promise<T>) => {
    setStage(label);
    try {
      return await fn();
    } finally {
      setStage(null);
    }
  };

  /** P5: human modify r2 → r2_2, then model decompose → r20*. */
  const reviseGoal = () =>
    run('Suggesting steps for the revised goal', async () => {
      const r2_2 = goalDraft.trim();
      update((s) => ({ r2: [...s.r2, r2_2], r20: [] }));
      if (!state.r8) return;
      const r20 = await api<string[]>('suggest-steps', { graph: state.r8, r2: r2_2, r6: currentR6(state) });
      update({ r20 });
    });

  return (
    <section className="panel">
      <h2>Request <span className="id">r1</span></h2>
      <textarea
        rows={4}
        placeholder="What do you want to find out? e.g. Which product grows fastest in online sales, by region?"
        value={state.r1}
        onChange={(e) => update({ r1: e.target.value })}
      />
      <div className="muted small">{state.dataset ? `The schema of ${state.dataset.name} is attached to the request.` : 'Load a dataset to attach its schema.'}</div>
      <div className="row">
        <button className="primary" disabled={!state.r1.trim() || !!busy} onClick={plan}>Plan analysis</button>
        <button disabled={!!busy} onClick={() => confirm('Clear the current plan?') && reset()}>New plan</button>
      </div>
      {busy && <div className="loading">{stage ?? busy}…</div>}
      {error && <div className="error">{error}</div>}

      {state.r2.length > 0 && (
        <>
          <h2>Goal <span className="id">r2_{state.r2.length}</span></h2>
          <textarea rows={7} value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} />
          {state.r8 && (
            <div className="row">
              <button disabled={!!busy || goalDraft.trim() === goal.trim() || !goalDraft.trim()} onClick={reviseGoal}>Save goal &amp; suggest steps</button>
              {state.r2.length > 1 && (
                <details className="history">
                  <summary>{state.r2.length} versions</summary>
                  {state.r2.map((g, i) => <p key={i}><b>v{i + 1}</b> {g}</p>)}
                </details>
              )}
            </div>
          )}
        </>
      )}

      {state.r20.length > 0 && (
        <>
          <h3>Suggested changes for the revised goal <span className="id">r20*</span></h3>
          <ul className="suggestions">
            {state.r20.map((s, i) => (
              <li key={i}>
                {s}
                <button className="link" onClick={() => update({ r17: s.replace(/^(Add|Change [^:]*):\s*/i, '') })}>use as new step ↗</button>
              </li>
            ))}
          </ul>
        </>
      )}

      {state.r3 && (
        <>
          <h2>Specification <span className="id">r3</span> {state.r4 && <span className={`badge verdict-${state.r4.value}`} title="r4 — automatic check">{state.r4.value}</span>}</h2>
          <dl className="spec">
            <dt>Objective</dt><dd>{state.r3.objective}</dd>
            <dt>Columns used</dt><dd>{state.r3.referenced_columns.map((c) => <code key={c}>{c}</code>)}</dd>
            <dt>Operations</dt><dd><ol>{state.r3.operations.map((o, i) => <li key={i}>{o}</li>)}</ol></dd>
            <dt>Output</dt><dd>{state.r3.expected_output}</dd>
            {state.r3.open_questions.length > 0 && (<><dt>Open questions</dt><dd><ul>{state.r3.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ul></dd></>)}
          </dl>
          {state.r4 && state.r4.reasons.length > 0 && (
            <div className={`verdict-box verdict-${state.r4.value}`}>
              <b>Check <span className="id">r4</span>:</b>
              <ul>{state.r4.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
