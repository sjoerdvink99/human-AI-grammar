import { useMemo, useState } from 'react';
import { matchSpans } from '../core/match';
import type { HumanLabel, LabelingFunction, Prediction, Row, RowTag, Span } from '../core/types';

interface Props {
  rows: Row[]; // r31 (ranked r1)
  labels: string[];
  humanLabels: HumanLabel[]; // r3
  predictions: Prediction[]; // r8
  evidence: Span[]; // r9
  filter: Set<string> | null; // r16
  preview: LabelingFunction | null; // r6_2 being edited (P5)
  custom: Prediction[] | null; // r12
  clusters: RowTag[]; // r24
  llmLabels: RowTag[]; // r26
  voteLabels: RowTag[] | null; // r29
  onAssign: (rowId: string, label: string | null) => void;
  onSpan: (phrase: string, rowId: string) => void;
}

const PAGE = 60;

type Mark = { start: number; end: number; kind: 'evidence' | 'preview'; title?: string };

/** Renders text with r9 evidence spans (filled) and r14 preview spans (outlined). */
function Highlighted({ text, marks }: { text: string; marks: Mark[] }) {
  if (!marks.length) return <>{text}</>;
  const cuts = new Set<number>([0, text.length]);
  for (const m of marks) { cuts.add(m.start); cuts.add(m.end); }
  const pts = [...cuts].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    if (a === b) continue;
    const on = marks.filter((m) => m.start <= a && m.end >= b);
    const seg = text.slice(a, b);
    if (!on.length) parts.push(<span key={a}>{seg}</span>);
    else {
      const cls = [...new Set(on.map((m) => m.kind))].join(' ');
      parts.push(<mark key={a} className={cls} title={on.map((m) => m.title).filter(Boolean).join(', ')}>{seg}</mark>);
    }
  }
  return <>{parts}</>;
}

export function DataTable(p: Props) {
  const [limit, setLimit] = useState(PAGE);
  const [pop, setPop] = useState<{ phrase: string; rowId: string; x: number; y: number } | null>(null);

  const human = useMemo(() => new Map(p.humanLabels.map((h) => [h.rowId, h.label])), [p.humanLabels]);
  const pred = useMemo(() => new Map(p.predictions.map((x) => [x.rowId, x])), [p.predictions]);
  const custom = useMemo(() => (p.custom ? new Map(p.custom.map((x) => [x.rowId, x])) : null), [p.custom]);
  const evidence = useMemo(() => {
    const m = new Map<string, Mark[]>();
    for (const s of p.evidence) {
      const l = m.get(s.rowId) ?? [];
      l.push({ start: s.start, end: s.end, kind: 'evidence', title: s.lfId });
      m.set(s.rowId, l);
    }
    return m;
  }, [p.evidence]);
  // Process 5, tool_2 match: r6_2 → r14 (live while editing)
  const preview = useMemo(() => {
    const m = new Map<string, Mark[]>();
    if (!p.preview) return m;
    for (const s of matchSpans(p.rows, p.preview)) {
      const l = m.get(s.rowId) ?? [];
      l.push({ start: s.start, end: s.end, kind: 'preview', title: 'edited LF' });
      m.set(s.rowId, l);
    }
    return m;
  }, [p.preview, p.rows]);
  const tag = (tags: RowTag[] | null) => (tags ? new Map(tags.map((t) => [t.rowId, t])) : null);
  const clusters = useMemo(() => (p.clusters.length ? tag(p.clusters) : null), [p.clusters]);
  const llm = useMemo(() => (p.llmLabels.length ? tag(p.llmLabels) : null), [p.llmLabels]);
  const votes = useMemo(() => tag(p.voteLabels), [p.voteLabels]);

  const visible = p.filter ? p.rows.filter((r) => p.filter!.has(r.id)) : p.rows;
  const shown = visible.slice(0, limit);

  // Process 4, human select: a text selection inside a row becomes r13
  const onMouseUp = (rowId: string, e: React.MouseEvent) => {
    const sel = window.getSelection();
    const phrase = sel?.toString().trim() ?? '';
    if (phrase.length < 2 || phrase.length > 80) return setPop(null);
    setPop({ phrase, rowId, x: e.clientX, y: e.clientY });
  };

  return (
    <div className="table-wrap" onScroll={() => setPop(null)}>
      <table className="data">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Text <span className="muted small">(select a phrase to make a labeling function)</span></th>
            <th>Your label</th>
            <th>Model</th>
            {custom && <th title="Model trained on the LFs you picked (process 3)">Picked-LF model</th>}
            {votes && <th title="Aggregated LF votes (process 10)">LF vote</th>}
            {llm && <th title="Labels from the LLM (process 9)">LLM</th>}
            {clusters && <th title="Embedding clusters (process 8)">Cluster</th>}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => {
            const h = human.get(row.id);
            const x = pred.get(row.id);
            const marks = [...(evidence.get(row.id) ?? []), ...(preview.get(row.id) ?? [])];
            const c = custom?.get(row.id);
            const v = votes?.get(row.id);
            const l = llm?.get(row.id);
            const cl = clusters?.get(row.id);
            const disagree = h && x && !x.abstain && x.label !== h;
            return (
              <tr key={row.id} id={`row-${row.id}`} className={[h ? 'labeled' : '', preview.has(row.id) ? 'previewed' : ''].join(' ')}>
                <td className="num muted">{row.id.replace('row', '')}</td>
                <td className="text" onMouseUp={(e) => onMouseUp(row.id, e)}>
                  <Highlighted text={row.text} marks={marks} />
                  {Object.keys(row.extra).length > 0 && (
                    <div className="extra">{Object.entries(row.extra).slice(0, 3).map(([k, val]) => <span key={k}>{k}: {val}</span>)}</div>
                  )}
                </td>
                <td className="labels">
                  {p.labels.map((lab) => (
                    <button
                      key={lab}
                      data-label={lab}
                      className={h === lab ? 'chip on' : 'chip'}
                      onClick={() => p.onAssign(row.id, h === lab ? null : lab)}
                      title={h === lab ? 'Click to remove label' : `Label as ${lab}`}
                    >{lab}</button>
                  ))}
                </td>
                <td className="pred">
                  {x && !x.abstain ? (
                    <div className={disagree ? 'predcell disagree' : 'predcell'} title={x.probs.map((q, i) => `${p.labels[i]}: ${(q * 100).toFixed(0)}%`).join('\n')}>
                      <span className="pill" data-label={x.label}>{x.label}</span>
                      <span className="conf"><span style={{ width: `${x.confidence * 100}%` }} /></span>
                      <span className="small muted">{(x.confidence * 100).toFixed(0)}%</span>
                    </div>
                  ) : <span className="muted small">{x ? 'no LF fires' : '—'}</span>}
                </td>
                {custom && <td>{c && !c.abstain ? <span className="pill" data-label={c.label}>{c.label}</span> : <span className="muted small">—</span>}</td>}
                {votes && <td title={v?.note}>{v ? <span className="pill" data-label={v.label}>{v.label}</span> : <span className="muted small">no votes</span>}</td>}
                {llm && <td title={l?.note}>{l ? <span className="pill" data-label={l.label}>{l.label}</span> : <span className="muted small">—</span>}</td>}
                {clusters && <td>{cl ? <span className="small">{cl.label}</span> : <span className="muted small">—</span>}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {visible.length > limit && <button className="more" onClick={() => setLimit(limit + PAGE)}>Show more ({visible.length - limit} left)</button>}
      {!visible.length && <p className="muted pad">No rows match.</p>}
      {pop && (
        <div className="popover" style={{ left: pop.x + 8, top: pop.y + 8 }}>
          <div className="small muted">Labeling function from selection</div>
          <code>“{pop.phrase}”</code>
          <div className="row gap">
            <button className="primary" onClick={() => { p.onSpan(pop.phrase, pop.rowId); setPop(null); window.getSelection()?.removeAllRanges(); }}>Make LF</button>
            <button className="ghost" onClick={() => setPop(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
