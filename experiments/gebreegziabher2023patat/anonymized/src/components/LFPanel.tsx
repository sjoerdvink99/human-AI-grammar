import { useMemo, useState } from 'react';
import { compileLF, LFSyntaxError } from '../core/lf';
import { labeledAccuracy } from '../core/labelModel';
import { matchSpans } from '../core/match';
import type { HumanLabel, LabelingFunction, LabelModelWeights, LFStats, Prediction, Row } from '../core/types';

interface Props {
  candidates: LabelingFunction[]; // r5
  selected: LabelingFunction[]; // r6
  stats: Map<string, LFStats>;
  labels: string[];
  picked: string[]; // r10
  focusedLF: string | null; // r15
  editing: { id: string; code: string } | null; // r6_2 draft
  rows: Row[];
  custom: { weights: LabelModelWeights; predictions: Prediction[]; lfIds: string[] } | null;
  humanLabels: HumanLabel[];
  onPick: (ids: string[]) => void;
  onTrainPicked: () => void;
  onFocus: (id: string) => void;
  onEdit: (e: { id: string; code: string } | null) => void;
  onSaveEdit: (id: string, code: string) => void;
  onDelete: (id: string) => void;
  onAdd: (code: string) => void;
}

const SOURCE: Record<string, string> = { auto: 'generated', span: 'from selection', user: 'yours' };

export function LFPanel(p: Props) {
  const [view, setView] = useState<'selected' | 'all'>('selected');
  const [draft, setDraft] = useState('');
  const selectedIds = useMemo(() => new Set(p.selected.map((l) => l.id)), [p.selected]);
  const list = view === 'selected' ? p.selected : p.candidates;
  const pickedSet = new Set(p.picked);

  const togglePick = (id: string) => p.onPick(pickedSet.has(id) ? p.picked.filter((x) => x !== id) : [...p.picked, id]);
  const draftErr = draft ? compileLF(draft) : null;

  return (
    <div className="panel">
      <div className="row between">
        <div className="seg">
          <button className={view === 'selected' ? 'on' : ''} onClick={() => setView('selected')}>Selected ({p.selected.length})</button>
          <button className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>All candidates ({p.candidates.length})</button>
        </div>
      </div>
      <p className="small muted">
        Click an LF to filter the table to rows it covers. Tick LFs to train a separate model on just those. Select text in the table to create one.
      </p>

      {/* Process 3: human select r10 → model_1 train/assign */}
      <div className="pickbar">
        <span>{p.picked.length} picked</span>
        <button disabled={!p.picked.length} onClick={p.onTrainPicked} className="primary small">Train on picked LFs</button>
        {p.picked.length > 0 && <button className="ghost small" onClick={() => p.onPick([])}>clear</button>}
      </div>
      {p.custom && (
        <div className="note small">
          Picked-LF model: {p.custom.lfIds.length} LFs, covers {p.custom.predictions.filter((x) => !x.abstain).length}/{p.rows.length} rows,
          accuracy on your labels {fmtPct(labeledAccuracy(p.custom.predictions, p.humanLabels))}. See the “Picked-LF model” column.
        </div>
      )}

      {!list.length && <p className="muted">No labeling functions yet. Label a few rows per class and run the pipeline, or select a phrase in the table.</p>}
      <ul className="lflist">
        {list.map((lf) => {
          const st = p.stats.get(lf.id);
          const isEditing = p.editing?.id === lf.id;
          return (
            <li key={lf.id} className={[p.focusedLF === lf.id ? 'focused' : '', selectedIds.has(lf.id) ? '' : 'unselected'].join(' ')}>
              <div className="lfhead">
                <input type="checkbox" checked={pickedSet.has(lf.id)} onChange={() => togglePick(lf.id)} title="Pick for a custom model" />
                <code className="lfcode" onClick={() => p.onFocus(lf.id)} title="Show rows this LF covers">{lf.code}</code>
              </div>
              <div className="lfmeta small muted">
                <span className="tag">{SOURCE[lf.source]}</span>
                {!selectedIds.has(lf.id) && <span className="tag warn">not selected</span>}
                {st && <span>covers {st.hits} ({(st.coverage * 100).toFixed(0)}%)</span>}
                {st && <span>acc {st.accuracy === null ? 'n/a' : `${(st.accuracy * 100).toFixed(0)}% of ${st.labeledHits}`}</span>}
                <span className="spacer" />
                <button className="link" onClick={() => p.onEdit(isEditing ? null : { id: lf.id, code: lf.code })}>{isEditing ? 'close' : 'edit'}</button>
                <button className="link danger" onClick={() => p.onDelete(lf.id)}>delete</button>
              </div>
              {isEditing && p.editing && <LFEditor rows={p.rows} draft={p.editing} labels={p.labels} onChange={(code) => p.onEdit({ id: lf.id, code })} onSave={() => p.onSaveEdit(lf.id, p.editing!.code)} />}
            </li>
          );
        })}
      </ul>

      <details className="add-lf">
        <summary>Write a new labeling function</summary>
        <textarea rows={2} placeholder={`when word("refund") and not word("thanks") -> ${p.labels[0] ?? 'label'}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
        {draftErr instanceof LFSyntaxError && <div className="error small">{draftErr.message} (at {draftErr.pos})</div>}
        {draftErr && !(draftErr instanceof LFSyntaxError) && !p.labels.includes(draftErr.label) && <div className="error small">Unknown label “{draftErr.label}”</div>}
        <button className="primary small" disabled={!draft || draftErr instanceof LFSyntaxError || (draftErr !== null && !p.labels.includes(draftErr.label))} onClick={() => { p.onAdd(draft.trim()); setDraft(''); }}>Add</button>
        <Syntax />
      </details>
    </div>
  );
}

/** Process 5: human modify r6 → r6_2, with live tool_2 match → r14 shown in the table. */
function LFEditor({ rows, draft, labels, onChange, onSave }: { rows: Row[]; draft: { id: string; code: string }; labels: string[]; onChange: (c: string) => void; onSave: () => void }) {
  const parsed = compileLF(draft.code);
  const err = parsed instanceof LFSyntaxError ? `${parsed.message} (at ${parsed.pos})` : !labels.includes(parsed.label) ? `Unknown label “${parsed.label}”` : '';
  const spans = useMemo(() => (err ? [] : matchSpans(rows, { id: draft.id, code: draft.code, source: 'user' })), [rows, draft, err]);
  const nRows = new Set(spans.map((s) => s.rowId)).size;
  return (
    <div className="editor">
      <textarea rows={3} value={draft.code} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      {err ? <div className="error small">{err}</div> : <div className="small muted">Matches {nRows} rows · {spans.filter((s) => s.end > s.start).length} spans (outlined in the table)</div>}
      <button className="primary small" disabled={!!err} onClick={onSave}>Save LF</button>
      <Syntax />
    </div>
  );
}

function Syntax() {
  return (
    <div className="small muted syntax">
      <code>when COND -&gt; label</code> · COND: <code>word("x")</code>, <code>contains("x")</code>, <code>regex("x")</code>, combined with <code>and</code>, <code>or</code>, <code>not</code>, <code>( )</code>
    </div>
  );
}

function fmtPct(x: number | null) {
  return x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`;
}
