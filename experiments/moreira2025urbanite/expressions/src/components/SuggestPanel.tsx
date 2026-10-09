// Process 4: suggestion_request -> candidate_nodes* -> selected_node -> dataflow_2.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { step, useStore } from '../store';
import { addNode } from '../../shared/tool1';
import type { CandidateNode } from '../../shared/types';
import { Busy } from './ui';

export function SuggestPanel() {
  const dataflow = useStore((s) => s.dataflow);
  const busy = useStore((s) => s.busy.p4);
  const [request, setRequest] = useState('');
  const [candidates, setCandidates] = useState<CandidateNode[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [peek, setPeek] = useState<number | null>(null);

  useEffect(() => {
    const h = (e: Event) => setRequest((e as CustomEvent<string>).detail);
    window.addEventListener('suggest-request', h);
    return () => window.removeEventListener('suggest-request', h);
  }, []);
  if (!dataflow) return null;

  const suggest = async () => {
    setCandidates([]); setChosen(null);
    const s = useStore.getState();
    const r = await step('p4', 'Generating candidate nodes…', () => api.suggestNodes(s.dataflow!, request, s.datasets));
    if (r) {
      if (!r.length) useStore.getState().setError('p4', 'No valid candidates were generated; try again.');
      setCandidates(r);
    }
  };

  // [tool_1 compose] dataflow_1 + selected_node_1 -> dataflow_2
  const add = () => {
    if (chosen === null) return;
    const s = useStore.getState();
    const next = addNode(s.dataflow!, candidates[chosen]);
    s.commitDataflow(next, `Added "${candidates[chosen].title}"`);
    s.set({ selectedNodeId: next.nodes[next.nodes.length - 1].id });
    setCandidates([]); setChosen(null); setRequest('');
  };

  const titleOf = (id: string) => dataflow.nodes.find((n) => n.id === id)?.title ?? id;

  return (
    <section className="panel">
      <h3>Suggest next step</h3>
      <textarea rows={2} value={request} placeholder="e.g. Rank the regions by growth and keep the top 3" onChange={(e) => setRequest(e.target.value)} />
      <div className="row">
        <button disabled={!request.trim() || !!busy} onClick={suggest}>{candidates.length ? 'Regenerate' : 'Suggest nodes'}</button>
      </div>
      <Busy k="p4" />
      {candidates.length > 0 && (
        <>
          <div className="cards">
            {candidates.map((c, i) => (
              <div key={i} className={`card ${chosen === i ? 'on' : ''}`} onClick={() => setChosen(i)}>
                <div className="row between">
                  <strong>{c.title}</strong>
                  <input type="radio" checked={chosen === i} readOnly />
                </div>
                <div className="small">{c.subtask}</div>
                <div className="muted small">reads from: {c.parentIds.map(titleOf).join(', ') || 'last node'}</div>
                <div className="muted small"><em>{c.rationale}</em></div>
                <button className="link small" onClick={(e) => { e.stopPropagation(); setPeek(peek === i ? null : i); }}>{peek === i ? 'hide code' : 'show code'}</button>
                {peek === i && <pre className="code small">{c.code}</pre>}
              </div>
            ))}
          </div>
          <div className="row">
            <button className="primary" disabled={chosen === null} onClick={add}>Add selected node to dataflow</button>
            <button className="link" onClick={() => setCandidates([])}>discard</button>
          </div>
        </>
      )}
    </section>
  );
}
