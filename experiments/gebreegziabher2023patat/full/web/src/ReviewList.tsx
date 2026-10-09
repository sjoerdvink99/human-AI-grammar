// The data table (reviews_1): coding (processes 1, 2), recommendation review (process 2),
// evidence highlighting (process 4), and the filtered / grouped / ranked views.
import { useMemo, useRef, useState } from 'react';
import { api } from './api';
import type { AppState, Code, Group, ItemFilter, RankingStrategy, ReviewView, Span } from './types';
import type { Run } from './App';

const PAGE = 60;

export function ReviewList({ state, run, activeCodeId, groups, ranking, filter, search, show }: {
  state: AppState; run: Run; activeCodeId: string | null; groups: Group[] | null;
  ranking: { codeId: string; strategy: RankingStrategy; ranked: string[]; probs: Record<string, number> } | null;
  filter: ItemFilter | null; search: string; show: 'all' | 'unannotated' | 'recommended';
}) {
  const [limit, setLimit] = useState(PAGE);
  const byId = useMemo(() => new Map(state.reviews.map((r) => [r.id, r])), [state.reviews]);
  const codeById = useMemo(() => new Map(state.codebook.codes.map((c) => [c.id, c])), [state.codebook.codes]);
  const filterSpans = useMemo(() => new Map((filter?.items || []).map((m) => [m.reviewId, m.spans])), [filter]);

  const visible = useMemo(() => {
    let ids = ranking ? ranking.ranked.filter((id) => byId.has(id)) : state.reviews.map((r) => r.id);
    const q = search.trim().toLowerCase();
    return ids.filter((id) => {
      const r = byId.get(id)!;
      if (filter && !filterSpans.has(id)) return false;
      if (q && !r.text.toLowerCase().includes(q)) return false;
      if (show === 'unannotated' && r.annotations.length) return false;
      if (show === 'recommended' && !r.recommendations.length) return false;
      return true;
    });
  }, [ranking, state.reviews, byId, search, filter, filterSpans, show]);

  const card = (id: string) => (
    <ReviewCard key={id} review={byId.get(id)!} state={state} run={run} codeById={codeById} activeCodeId={activeCodeId}
      filterSpans={filterSpans.get(id)} confidence={ranking ? ranking.probs[id] : undefined} />
  );

  if (groups) {
    const vis = new Set(visible);
    const order = new Map(visible.map((id, i) => [id, i]));
    return (
      <div className="reviews">
        {groups.map((g) => {
          const ids = g.reviewIds.filter((id) => vis.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
          if (!ids.length) return null;
          const gc = g.codeId ? codeById.get(g.codeId) : undefined;
          return (
            <details key={g.id} className="group" open>
              <summary>
                {gc && <span className="swatch" style={{ background: gc.color }} />}
                <span className="glabel">{g.label}</span> <span className="muted">({ids.length})</span>
              </summary>
              {ids.map(card)}
            </details>
          );
        })}
      </div>
    );
  }

  return (
    <div className="reviews">
      {ranking && <div className="muted small">Ranked by {ranking.strategy === 'uncertain' ? 'least confident' : `most confident ${ranking.strategy}`} prediction for “{codeById.get(ranking.codeId)?.name}”.</div>}
      {visible.length === 0 && <p className="muted">No items match.</p>}
      {visible.slice(0, limit).map(card)}
      {visible.length > limit && <button className="more" onClick={() => setLimit(limit + PAGE)}>Show more ({visible.length - limit} left)</button>}
    </div>
  );
}

function ReviewCard({ review, state, run, codeById, activeCodeId, filterSpans, confidence }: {
  review: ReviewView; state: AppState; run: Run; codeById: Map<string, Code>; activeCodeId: string | null;
  filterSpans?: Span[]; confidence?: number;
}) {
  const textRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ start: number; end: number } | null>(null);
  const [evCode, setEvCode] = useState<string>('');
  const [addCode, setAddCode] = useState('');
  const active = activeCodeId ? codeById.get(activeCodeId) : undefined;
  const annFor = (codeId: string) => review.annotations.find((a) => a.codeId === codeId);

  // [human assign]
  const assign = (codeId: string, label: 1 | -1 | 0) =>
    run('Saving', () => api<{ retrained: boolean }>('/annotations', { reviewId: review.id, codeId, label }));

  // [human select] evidence_span: character offsets of the browser selection within the text
  const onMouseUp = () => {
    const s = window.getSelection();
    const el = textRef.current;
    if (!s || s.isCollapsed || !el || !s.rangeCount) return;
    const range = s.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    let start = pre.toString().length;
    let end = start + range.toString().length;
    while (start < end && /\s/.test(review.text[start])) start++;
    while (end > start && /\s/.test(review.text[end - 1])) end--;
    if (end > start) {
      setSel({ start, end });
      setEvCode(activeCodeId || review.recommendations[0]?.codeId || state.codebook.codes[0]?.id || '');
    }
  };

  const submitEvidence = async (polarity: 1 | -1) => {
    if (!sel || !evCode) return;
    await run('Synthesizing patterns from your highlight', () => api('/evidence', { reviewId: review.id, codeId: evCode, ...sel, polarity }));
    setSel(null);
    window.getSelection()?.removeAllRanges();
  };

  const uncoded = state.codebook.codes.filter((c) => !annFor(c.id) && !review.recommendations.some((r) => r.codeId === c.id));

  return (
    <div className="card">
      <div className="cardtext" ref={textRef} onMouseUp={onMouseUp}>
        <HighlightedText review={review} codeById={codeById} filterSpans={filterSpans} selection={sel} />
      </div>
      {confidence !== undefined && <div className="conf" title="P(code) from the linear model"><span style={{ width: `${confidence * 100}%` }} /> {(confidence * 100).toFixed(0)}%</div>}
      {sel && (
        <div className="evidence-bar">
          <span>Highlighted “{review.text.slice(sel.start, sel.end)}” as the reason this item</span>
          <button className="primary" onClick={() => submitEvidence(1)}>has</button>
          <button onClick={() => submitEvidence(-1)}>does not have</button>
          <select value={evCode} onChange={(e) => setEvCode(e.target.value)}>
            {state.codebook.codes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="link" onClick={() => { setSel(null); window.getSelection()?.removeAllRanges(); }}>cancel</button>
        </div>
      )}
      <div className="chips">
        {review.annotations.map((a) => {
          const c = codeById.get(a.codeId);
          if (!c) return null;
          return (
            <span key={a.codeId} className={`chip ann ${a.label > 0 ? 'pos' : 'neg'}`} style={{ borderColor: c.color, background: a.label > 0 ? c.color + '30' : undefined }}
              title={a.label > 0 ? 'You coded this item with this code' : 'You marked this item as NOT having this code'}>
              {a.label > 0 ? '' : 'not '}{c.name}
              <button className="x" title="clear" onClick={() => assign(a.codeId, 0)}>×</button>
            </span>
          );
        })}
        {review.recommendations.map((r) => {
          const c = codeById.get(r.codeId);
          if (!c) return null;
          return (
            <span key={r.codeId} className="chip rec" style={{ borderColor: c.color }} title={`Recommended because it matches: ${r.keys.join(', ')}`}>
              {c.name}? <span className="muted">{(r.prob * 100).toFixed(0)}%</span>
              <button className="accept" title="Accept recommendation" onClick={() => assign(r.codeId, 1)}>✓</button>
              <button className="reject" title="Reject recommendation" onClick={() => assign(r.codeId, -1)}>✗</button>
            </span>
          );
        })}
        <span className="quick">
          {active && !annFor(active.id) && !review.recommendations.some((r) => r.codeId === active.id) && (
            <>
              <button className="small" style={{ borderColor: active.color }} onClick={() => assign(active.id, 1)}>+ {active.name}</button>
              <button className="small" onClick={() => assign(active.id, -1)} title={`Mark as not ${active.name}`}>− </button>
            </>
          )}
          {uncoded.length > 0 && (
            <select className="small" value={addCode} onChange={(e) => { const v = e.target.value; setAddCode(''); if (v) assign(v, 1); }}>
              <option value="">+ code…</option>
              {uncoded.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </span>
      </div>
    </div>
  );
}

/** Text with matched_spans (code-coloured underline), evidence spans, filter matches and the current selection. */
function HighlightedText({ review, codeById, filterSpans, selection }: {
  review: ReviewView; codeById: Map<string, Code>; filterSpans?: Span[]; selection: Span | null;
}) {
  const text = review.text;
  type Mark = Span & { kind: 'match' | 'evidence' | 'filter' | 'sel'; color?: string; title?: string; polarity?: number };
  const marks: Mark[] = [
    ...review.spans.map((s) => ({ ...s, kind: 'match' as const, color: codeById.get(s.codeId)?.color, title: `${codeById.get(s.codeId)?.name}: ${s.key}` })),
    ...review.evidence.map((e) => ({ ...e, kind: 'evidence' as const, color: codeById.get(e.codeId)?.color, polarity: e.polarity, title: `Your evidence ${e.polarity > 0 ? 'for' : 'against'} ${codeById.get(e.codeId)?.name}` })),
    ...(filterSpans || []).map((s) => ({ ...s, kind: 'filter' as const })),
    ...(selection ? [{ ...selection, kind: 'sel' as const }] : []),
  ];
  const cuts = [...new Set([0, text.length, ...marks.flatMap((m) => [m.start, m.end])])].filter((x) => x >= 0 && x <= text.length).sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const on = marks.filter((m) => m.start <= a && m.end >= b);
    if (!on.length) { segs.push(<span key={a}>{text.slice(a, b)}</span>); continue; }
    const match = on.find((m) => m.kind === 'match');
    const ev = on.find((m) => m.kind === 'evidence');
    const style: React.CSSProperties = {};
    if (match) { style.borderBottom = `2px solid ${match.color}`; }
    if (ev) { style.outline = `1px dashed ${ev.color}`; if (ev.polarity! < 0) style.background = '#fee2e2'; }
    if (on.some((m) => m.kind === 'filter')) style.background = '#ffe58a';
    if (on.some((m) => m.kind === 'sel')) style.background = '#bfdbfe';
    segs.push(<span key={a} style={style} title={on.map((m) => m.title).filter(Boolean).join('\n')}>{text.slice(a, b)}</span>);
  }
  return <>{segs}</>;
}
