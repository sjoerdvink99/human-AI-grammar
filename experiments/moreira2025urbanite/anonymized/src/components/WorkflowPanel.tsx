// Workflow graph r8 + step instructions r6* (Process 3 select, Process 6 edit steps → recompose goal).
import { useEffect, useState } from 'react';
import { api, useAction } from '../lib/api.ts';
import { currentR6, last, usePlan } from '../state.ts';
import { NodeLinkView } from './NodeLinkView.tsx';

export function WorkflowPanel() {
  const { state, update } = usePlan();
  const { busy, error, run } = useAction();
  const r8 = state.r8!;
  const r6 = currentR6(state);
  const [draft, setDraft] = useState<Record<string, string>>(r6);
  useEffect(() => setDraft(currentR6(state)), [state.r6]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = r8.nodes.some((n) => (draft[n.id] ?? '') !== (r6[n.id] ?? ''));

  /** P3 human select: an r6 item becomes r15_1 for that step. */
  const selectStep = (id: string) =>
    update((s) => ({
      selectedStep: id,
      steps: s.steps[id] ? s.steps : { ...s.steps, [id]: { r15: [currentR6(s)[id] ?? r8.nodes.find((n) => n.id === id)?.title ?? ''], r16: [] } },
    }));

  /** P6: human modify r6 → r6_2, model compose r2_2 + r6_2 → r2_3. */
  const recompose = () =>
    run('Updating goal from steps', async () => {
      const r6_2 = { ...r6, ...draft };
      update((s) => ({ r6: [...s.r6, r6_2] }));
      const steps = r8.nodes.map((n) => ({ title: n.title, instruction: r6_2[n.id] ?? '' }));
      const r2_3 = await api<string>('recompose-goal', { r2: last(state.r2), steps });
      update((s) => ({ r2: [...s.r2, r2_3] }));
    });

  return (
    <section className="panel">
      <h2>Workflow <span className="id">r8 · {r8.history.length > 0 ? `v${r8.history.findIndex((h) => h.id === r8.version) + 1}` : ''}</span></h2>
      <NodeLinkView
        nodes={r8.nodes.map((n) => ({ id: n.id, label: n.title, sub: state.steps[n.id]?.r16.length ? 'code ✓' : undefined, tone: state.steps[n.id]?.r16.length ? 'done' : 'default' }))}
        edges={r8.edges}
        selected={state.selectedStep}
        onClick={selectStep}
      />
      <h3>Step instructions <span className="id">r6*{state.r6.length > 1 ? ` · v${state.r6.length}` : ''}</span></h3>
      <ol className="steps">
        {r8.nodes.map((n) => (
          <li key={n.id} className={state.selectedStep === n.id ? 'selected' : ''}>
            <div className="step-head">
              <b>{n.title}</b>
              <button className="link" onClick={() => selectStep(n.id)}>{state.selectedStep === n.id ? 'selected' : 'open →'}</button>
            </div>
            <textarea rows={2} value={draft[n.id] ?? ''} onChange={(e) => setDraft({ ...draft, [n.id]: e.target.value })} />
          </li>
        ))}
      </ol>
      <div className="row">
        <button disabled={!dirty || !!busy} onClick={recompose}>Save steps &amp; update goal</button>
        {dirty && <button className="link" onClick={() => setDraft(r6)}>discard edits</button>}
      </div>
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}
    </section>
  );
}
