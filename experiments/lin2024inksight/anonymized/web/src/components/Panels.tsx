import { useState } from 'react';
import type { Annotation, ChartSpec, FactType, Insight, Row, SelectionKind, Suggestion } from '../../../shared/types';
import { formatNum, formatX, seriesOf, stripTags, xOf, yOf } from '../../../shared/tools';
import { DATASETS, parseCsv } from '../datasets';

// ---------- r2 source: bundled datasets or CSV upload ----------
export function DataPicker({ current, onSpec }: { current: string; onSpec: (key: string, s: ChartSpec) => void }) {
  const [csv, setCsv] = useState<{ name: string; columns: string[]; rows: Row[] } | null>(null);
  const [fields, setFields] = useState({ x: '', y: '', series: '' });

  const useCsv = () => {
    if (!csv || !fields.x || !fields.y) return;
    const sample = csv.rows.find((r) => r[fields.x] !== '')?.[fields.x];
    const xType = typeof sample === 'number' ? 'quantitative' : 'temporal';
    const rows = csv.rows.filter((r) => Number.isFinite(Number(r[fields.y])) && r[fields.x] !== '');
    onSpec(`csv:${csv.name}`, { title: csv.name, xField: fields.x, yField: fields.y, seriesField: fields.series || null, xType, rows });
  };

  return (
    <div className="data-picker">
      <select value={current.startsWith('csv:') ? '' : current} onChange={(e) => { const d = DATASETS.find((k) => k.key === e.target.value); if (d) onSpec(d.key, d.make()); }}>
        {current.startsWith('csv:') && <option value="">{current.slice(4)}</option>}
        {DATASETS.map((d) => <option key={d.key} value={d.key}>{d.key}</option>)}
      </select>
      <label className="file-btn">
        Upload CSV…
        <input
          type="file" accept=".csv,text/csv" hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const parsed = parseCsv(await f.text());
            setCsv({ name: f.name, ...parsed });
            setFields({ x: parsed.columns[0] ?? '', y: parsed.columns[1] ?? '', series: '' });
          }}
        />
      </label>
      {csv && (
        <span className="csv-fields">
          x <select value={fields.x} onChange={(e) => setFields({ ...fields, x: e.target.value })}>{csv.columns.map((c) => <option key={c}>{c}</option>)}</select>
          y <select value={fields.y} onChange={(e) => setFields({ ...fields, y: e.target.value })}>{csv.columns.map((c) => <option key={c}>{c}</option>)}</select>
          series <select value={fields.series} onChange={(e) => setFields({ ...fields, series: e.target.value })}><option value="">(none)</option>{csv.columns.map((c) => <option key={c}>{c}</option>)}</select>
          <button onClick={useCsv}>Use</button>
        </span>
      )}
    </div>
  );
}

// ---------- trace of process 1's tool steps: r4, r5, r6, r8 ----------
export function PipelineTrace(props: {
  spec: ChartSpec; kind: SelectionKind | null; rows: Row[]; factTypes: FactType[]; sentences: string[];
}) {
  const { spec, kind, rows, factTypes, sentences } = props;
  if (!kind) return <p className="empty">Drag on the chart to select a region (a click selects one x-position).</p>;
  return (
    <div className="trace">
      <div><span className="step">tool_1 assign</span> selection kind <span className="chip strong">{kind}</span></div>
      <div><span className="step">tool_1 select</span> {rows.length} rows</div>
      <RowsTable spec={spec} rows={rows} />
      <div><span className="step">tool_2 select</span> {factTypes.length ? factTypes.map((t) => <span key={t} className="chip">{t}</span>) : <em>no facts apply</em>}</div>
      {sentences.length > 0 && (
        <details>
          <summary><span className="step">tool_2 extract → tool_3 translate</span> {sentences.length} fact sentences</summary>
          <ol className="sentences">{sentences.map((s, i) => <li key={i}>{stripTags(s)}</li>)}</ol>
        </details>
      )}
    </div>
  );
}

function RowsTable({ spec, rows }: { spec: ChartSpec; rows: Row[] }) {
  const shown = rows.slice(0, 60);
  return (
    <div className="rows-table">
      <table>
        <thead><tr><th>{spec.xField}</th>{spec.seriesField && <th>{spec.seriesField}</th>}<th>{spec.yField}</th></tr></thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}><td>{formatX(xOf(r, spec), spec)}</td>{spec.seriesField && <td>{seriesOf(r, spec)}</td>}<td className="num">{formatNum(yOf(r, spec))}</td></tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown.length && <div className="muted">… {rows.length - shown.length} more</div>}
    </div>
  );
}

// ---------- r9: caption per selection, editable (process 3) ----------
export function CaptionPanel({ insight, onEdit, onRegenerate, onDiscard, busy }: {
  insight: Insight; busy: boolean;
  onEdit: (text: string) => void; onRegenerate: () => void; onDiscard: () => void;
}) {
  const current = insight.captionVersions[insight.captionVersions.length - 1];
  const [draft, setDraft] = useState(current);
  const [editing, setEditing] = useState(false);
  return (
    <div className="caption">
      {editing ? (
        <>
          <textarea rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row">
            <button className="primary" onClick={() => { if (draft.trim() && draft !== current) onEdit(draft.trim()); setEditing(false); }}>Save</button>
            <button onClick={() => { setDraft(current); setEditing(false); }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p>{current}</p>
          <div className="row">
            <button onClick={() => { setDraft(current); setEditing(true); }}>Edit caption</button>
            <button disabled={busy} onClick={onRegenerate} title="Ask the model again for this selection">Regenerate</button>
            {insight.captionVersions.length > 1 && (
              <select value="" onChange={(e) => { if (e.target.value !== '') onEdit(insight.captionVersions[Number(e.target.value)]); }}>
                <option value="">Versions ({insight.captionVersions.length})…</option>
                {insight.captionVersions.map((v, i) => <option key={i} value={i}>v{i + 1}: {v.slice(0, 50)}…</option>)}
              </select>
            )}
            <button className="danger" onClick={onDiscard}>Discard</button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------- r11*: annotation list with story selection (r18) and edit selection (r20) ----------
export function AnnotationList({ annotations, storyIds, selectedId, onToggleStory, onSelect, onAddToStory }: {
  annotations: Annotation[]; storyIds: string[]; selectedId: string | null;
  onToggleStory: (id: string) => void; onSelect: (id: string) => void; onAddToStory: () => void;
}) {
  if (!annotations.length) return <p className="empty">No annotations yet.</p>;
  return (
    <div className="ann-list">
      <ul>
        {annotations.map((a) => (
          <li key={a.id} className={a.id === selectedId ? 'selected' : ''}>
            <input type="checkbox" title="Select for story" checked={storyIds.includes(a.id)} onChange={() => onToggleStory(a.id)} />
            <span className={`chip type-${a.factType}`}>{a.factType}</span>
            <span className="ann-text" onClick={() => onSelect(a.id)}>{a.text}</span>
          </li>
        ))}
      </ul>
      <button className="primary" disabled={!storyIds.length} onClick={onAddToStory}>Add {storyIds.length || ''} to story</button>
    </div>
  );
}

// ---------- r20 selected annotation: modify text and anchor (process 6) ----------
export function AnnotationEditor({ annotation, spec, anchor, onText, onDelete, onClose }: {
  annotation: Annotation; spec: ChartSpec; anchor: { x: number; y: number } | undefined;
  onText: (t: string) => void; onDelete: () => void; onClose: () => void;
}) {
  return (
    <div className="ann-editor">
      <div className="row between"><strong>Edit annotation</strong><button onClick={onClose}>Done</button></div>
      <textarea rows={3} value={annotation.text} onChange={(e) => onText(e.target.value)} />
      {anchor && <div className="muted">Anchor at {formatX(anchor.x, spec)}, {formatNum(anchor.y)} — drag the dot on the chart to move it; drag the label to reposition it.</div>}
      <button className="danger" onClick={onDelete}>Delete annotation</button>
    </div>
  );
}

// ---------- r16*: suggestions with selection r17 and editing (process 2) ----------
export function SuggestionsPanel({ suggestions, selectedIds, onToggle, onText }: {
  suggestions: Suggestion[]; selectedIds: string[];
  onToggle: (id: string) => void; onText: (id: string, t: string) => void;
}) {
  return (
    <ul className="suggestions">
      {suggestions.map((s) => {
        const on = selectedIds.includes(s.id);
        return (
          <li key={s.id} className={on ? 'on' : ''}>
            <label className="row">
              <input type="checkbox" checked={on} onChange={() => onToggle(s.id)} />
              <span className={`chip type-${s.factType}`}>{s.range.series ?? 'all'}</span>
            </label>
            {on ? <textarea rows={2} value={s.text} onChange={(e) => onText(s.id, e.target.value)} /> : <span>{s.text}</span>}
          </li>
        );
      })}
    </ul>
  );
}
