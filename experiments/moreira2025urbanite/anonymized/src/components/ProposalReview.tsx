// Process 1, final part: human select (r5 → r7), tool compose (r5 + r7 → r8). Also: regenerate the decomposition (~).
import { useEffect, useState } from 'react';
import type { DecomposeOutput } from '../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { composeSubgraph, proposalGraph } from '../lib/graph.ts';
import { last, usePlan } from '../state.ts';
import { NodeLinkView } from './NodeLinkView.tsx';

export function ProposalReview() {
  const { state, update } = usePlan();
  const { busy, error, run } = useAction();
  const p = state.proposal!;
  const [r7, setR7] = useState<Set<string>>(new Set(p.r5.nodes.map((n) => n.id)));
  useEffect(() => setR7(new Set(p.r5.nodes.map((n) => n.id))), [p]);
  const toggle = (id: string) => setR7((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const byId = new Map(p.decomposition.steps.map((s) => [s.id, s]));

  const compose = () => {
    const selectedIds = p.r5.nodes.map((n) => n.id).filter((id) => r7.has(id));
    const r8 = composeSubgraph(p.r5, selectedIds);
    // r6* carries forward unchanged (all proposed step instructions).
    const r6 = Object.fromEntries(p.decomposition.steps.map((s) => [s.id, s.instruction]));
    update({ r8, r6: [r6], proposal: null, selectedStep: null });
  };

  const regenerate = () =>
    run('Regenerating steps', async () => {
      const d = await api<DecomposeOutput>('decompose', { r2: last(state.r2), r3: state.r3, r4: state.r4 });
      update({ proposal: { r5: proposalGraph(d, p.r5.columns), decomposition: d } });
    });

  return (
    <section className="panel">
      <h2>Proposed steps <span className="id">r5</span> — choose which to keep <span className="id">r7</span></h2>
      <NodeLinkView nodes={p.r5.nodes.map((n) => ({ id: n.id, label: n.title }))} edges={p.r5.edges} checked={r7} onToggle={toggle} />
      <ol className="proposal-list">
        {p.r5.nodes.map((n) => (
          <li key={n.id} className={r7.has(n.id) ? '' : 'unchecked'}>
            <label>
              <input type="checkbox" checked={r7.has(n.id)} onChange={() => toggle(n.id)} /> <b>{n.title}</b> <code className="muted">{n.id}</code>
            </label>
            <div className="muted">{byId.get(n.id)?.instruction}</div>
          </li>
        ))}
      </ol>
      <div className="row">
        <button className="primary" disabled={r7.size === 0 || !!busy} onClick={compose}>Compose workflow ({r7.size} steps)</button>
        <button disabled={!!busy} onClick={regenerate}>Regenerate</button>
      </div>
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}
    </section>
  );
}
