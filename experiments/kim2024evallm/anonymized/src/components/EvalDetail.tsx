// Process 8: [human select] r20 → [tool_1 extract] r21, r22, r23 → [tool_1 translate] r24
import { extractEvaluationDetail, highlightSegments } from "../../shared/tools";
import type { Criterion, Evaluation, Output } from "../../shared/types";
import { BarChart, scoreColor } from "./charts";

export function EvalDetail({ selected, outputs, evaluations, criteria, onClose, onSelect }: {
  selected: Evaluation; outputs: Output[]; evaluations: Evaluation[]; criteria: Criterion[];
  onClose: () => void; onSelect: (e: Evaluation) => void;
}) {
  const output = outputs.find((o) => o.id === selected.outputId);
  const { rationale, scores, evidence } = extractEvaluationDetail(selected, evaluations);
  const name = (id: string) => criteria.find((c) => c.id === id)?.name ?? id;
  const crit = criteria.find((c) => c.id === selected.criterionId);
  return (
    <aside className="drawer">
      <header className="panel-head">
        <h3>Evaluation detail <code className="rid">r20–r24</code></h3>
        <button className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="verdict" style={{ borderColor: scoreColor(selected.score) }}>
        <span className="score-big" style={{ background: scoreColor(selected.score) }}>{selected.score}</span>
        <div><strong>{crit?.name ?? selected.criterionId}</strong><p className="muted">{crit?.description}</p></div>
      </div>
      <h4>Rationale <code className="rid">r21</code></h4>
      <p>{rationale}</p>
      <h4>Output with evidence <code className="rid">r23 → r24</code></h4>
      <div className="output-text">
        {output ? highlightSegments(output.text, evidence).map((s, i) => (s.hit ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>)) : "(output missing)"}
      </div>
      {!evidence.length && <p className="muted small">The judge quoted no verifiable spans.</p>}
      <h4>All criteria for this output <code className="rid">r22</code></h4>
      <BarChart
        bars={scores.map((s) => ({ key: s.criterionId, label: name(s.criterionId), value: s.score, max: 5, selected: s.criterionId === selected.criterionId }))}
        format={(v) => `${v}/5`}
        onSelect={(cid) => { const e = evaluations.find((x) => x.outputId === selected.outputId && x.criterionId === cid); if (e) onSelect(e); }}
      />
    </aside>
  );
}
