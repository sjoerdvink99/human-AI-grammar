// Collapsible view of the intermediate representations of process 2 (r4 … r14).
import type { ExplorationTrace } from '../shared/types';

function Bars({ items }: { items: Array<{ label: string; value: number }> }) {
  return (
    <ul className="bars">
      {items.map((it) => (
        <li key={it.label}><span className="lbl">{it.label}</span><span className="bar"><span style={{ width: `${Math.round(it.value * 100)}%` }} /></span><span className="num">{it.value.toFixed(2)}</span></li>
      ))}
    </ul>
  );
}

export function Trace({ trace }: { trace: ExplorationTrace }) {
  const label = new Map(trace.r5_termGraph.nodes.map((n) => [n.id, n.label]));
  const concept = new Map(trace.r9_concepts.map((c) => [c.id, c.concept]));
  const maxHit = trace.r7_docHits[0]?.score || 1;
  return (
    <details className="trace">
      <summary>How this map was made</summary>
      <h4>r3 · focus highlights</h4>
      <ul>{trace.r3_focus.map((h) => <li key={h.id}>“{h.text}”</li>)}</ul>
      <h4>r4 · query terms <small>tool_6 extract</small></h4>
      <p>{trace.r4_terms.map((t) => t.term).join(' · ')}</p>
      <h4>r5 + r6 · term graph weights <small>tool_1 execute → model_1 translate</small></h4>
      <Bars items={[...trace.r6_nodeWeights].sort((a, b) => b.weight - a.weight).map((w) => ({ label: label.get(w.id) ?? w.id, value: w.weight }))} />
      <h4>r7 · documents <small>tool_2 execute</small></h4>
      <Bars items={trace.r7_docHits.map((h) => ({ label: h.title, value: h.score / maxHit }))} />
      <h4>r8 · matched passages <small>tool_3 match</small></h4>
      <p className="small">{trace.r8_passages.length} passages from {new Set(trace.r8_passages.map((p) => p.docId)).size} documents</p>
      <h4>r9 + r10 · concept relevance <small>tool_4 extract → model_2 translate</small></h4>
      <Bars items={[...trace.r10_conceptScores].sort((a, b) => b.score - a.score).map((s) => ({ label: concept.get(s.id) ?? s.id, value: s.score }))} />
      <h4>r14 · theme labels <small>model_3 generate</small></h4>
      <ul>{trace.r14_labels.map((l) => <li key={l.cluster}>cluster {l.cluster}: {l.label}</li>)}</ul>
    </details>
  );
}
