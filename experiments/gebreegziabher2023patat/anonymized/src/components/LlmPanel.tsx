import { useRef, useState } from 'react';
import { inBatches, postJSON } from '../api';
import type { HumanLabel, LlmMode, Prediction, Row, RowTag } from '../core/types';
import { BATCH } from '../shared/llm';

const MODES: Array<[LlmMode, string]> = [
  ['zero-shot', 'Zero-shot (label names only)'],
  ['few-shot-3', 'Few-shot: 3 examples per label'],
  ['few-shot-all', 'Few-shot: all your labels'],
];

/** Process 9: human specify r25 → model_3 assign r26. Labels come from r3 (the labels you have used). */
export function LlmPanel(p: {
  rows: Row[];
  humanLabels: HumanLabel[];
  mode: LlmMode;
  llmLabels: RowTag[];
  predictions: Prediction[];
  onMode: (m: LlmMode) => void;
  onLabels: (l: RowTag[]) => void;
}) {
  const [limit, setLimit] = useState(40);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState('');
  const abort = useRef<AbortController | null>(null);
  const labelSet = [...new Set(p.humanLabels.map((h) => h.label))];
  const labeledIds = new Set(p.humanLabels.map((h) => h.rowId));
  const textOf = new Map(p.rows.map((r) => [r.id, r.text]));
  const targets = p.rows.filter((r) => !labeledIds.has(r.id)).slice(0, limit);

  const run = async () => {
    setErr('');
    abort.current = new AbortController();
    const examples = p.humanLabels.map((h) => ({ text: textOf.get(h.rowId) ?? '', label: h.label })).filter((e) => e.text);
    setBusy({ done: 0, total: targets.length });
    const kept = p.llmLabels.filter((l) => !targets.some((t) => t.id === l.rowId));
    const { results, errors } = await inBatches(
      targets.map((r) => ({ id: r.id, text: r.text })),
      BATCH.assign,
      3,
      async (batch) => (await postJSON<{ labels: RowTag[] }>('/api/llm-assign', { rows: batch, examples, labels: labelSet, mode: p.mode }, abort.current!.signal)).labels,
      (done, total, partial) => { setBusy({ done, total }); p.onLabels([...kept, ...partial]); },
      abort.current.signal,
    );
    setBusy(null);
    p.onLabels([...kept, ...results]);
    if (errors.length) setErr(`${errors.length} batch(es) failed: ${errors[0]}`);
  };

  const pred = new Map(p.predictions.filter((x) => !x.abstain).map((x) => [x.rowId, x.label]));
  const both = p.llmLabels.filter((l) => pred.has(l.rowId));
  const agree = both.filter((l) => pred.get(l.rowId) === l.label).length;

  return (
    <div className="panel">
      <h3>Label with an LLM</h3>
      <p className="small muted">Claude labels unlabelled rows using the labels you have assigned so far ({labelSet.length ? labelSet.join(', ') : 'none yet'}). Results appear in the “LLM” column.</p>
      <div className="radio">
        {MODES.map(([m, t]) => (
          <label key={m}><input type="radio" checked={p.mode === m} onChange={() => p.onMode(m)} /> {t}</label>
        ))}
      </div>
      <label className="small">Rows to label (first unlabelled): <input type="number" min={1} max={1000} value={limit} onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 1))} style={{ width: 64 }} /></label>
      <div className="row gap">
        {!busy && <button className="primary" disabled={labelSet.length < 2 || !targets.length} onClick={run}>Label {targets.length} rows with Claude</button>}
        {busy && (
          <>
            <span className="spinner" /> <span className="small">{busy.done}/{busy.total}</span>
            <button className="ghost small" onClick={() => { abort.current?.abort(); setBusy(null); }}>Cancel</button>
          </>
        )}
        {p.llmLabels.length > 0 && !busy && <button className="ghost small" onClick={() => p.onLabels([])}>Clear</button>}
      </div>
      {labelSet.length < 2 && <p className="small muted">Label rows with at least two different labels first.</p>}
      {err && <p className="error small">{err}</p>}
      {p.llmLabels.length > 0 && (
        <p className="small">{p.llmLabels.length} rows labelled by the LLM{both.length ? ` · agrees with the label model on ${agree}/${both.length}` : ''}.</p>
      )}
    </div>
  );
}
