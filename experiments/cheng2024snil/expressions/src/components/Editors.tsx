// Processes 4, 5 and 6: human modify affordances over the composed news.
import { useEffect, useState } from 'react';
import { STAT_KEYS, STAT_LABEL, type BoxScoreRow, type ChartKind, type ChartSettings, type DataFact, type News, type StatKey } from '../../shared/types.ts';
import { ChartView } from './ChartView.tsx';

/** Process 4: episodes_1* -> episodes_2* by drag-and-drop (or arrows), then tool_5 compose -> reordered_news */
export function EpisodeList({ news, busy, onApply }: { news: News; busy: boolean; onApply: (order: string[]) => void }) {
  const [order, setOrder] = useState(news.episodes.map((e) => e.id));
  const [drag, setDrag] = useState<string | null>(null);
  useEffect(() => setOrder(news.episodes.map((e) => e.id)), [news]);
  const byId = new Map(news.episodes.map((e) => [e.id, e]));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setOrder(next);
  };
  const changed = order.join() !== news.episodes.map((e) => e.id).join();
  return (
    <div className="editor">
      <p className="muted">Drag episodes to change the story order.</p>
      <ol className="episode-list">
        {order.map((id, i) => {
          const e = byId.get(id)!;
          return (
            <li key={id} draggable onDragStart={() => setDrag(id)} onDragOver={(ev) => ev.preventDefault()}
              onDrop={() => { if (drag) move(order.indexOf(drag), i); setDrag(null); }} className={drag === id ? 'dragging' : ''}>
              <span className="grip">⋮⋮</span>
              <div className="ep-main"><strong>{e.title}</strong><div className="muted small">{e.description}</div></div>
              <div className="arrows">
                <button onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Move up">↑</button>
                <button onClick={() => move(i, i + 1)} disabled={i === order.length - 1} aria-label="Move down">↓</button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="row">
        <button className="primary" disabled={!changed || busy} onClick={() => onApply(order)}>Apply new order</button>
        <button disabled={!changed} onClick={() => setOrder(news.episodes.map((e) => e.id))}>Reset</button>
      </div>
    </div>
  );
}

/** Process 5: episode_descriptions_1* -> episode_descriptions_2* by editing text; the server re-derives facts, charts and narration. */
export function DescriptionEditor({ news, busy, onApply }: { news: News; busy: boolean; onApply: (edits: Record<string, string>) => void }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  useEffect(() => setEdits(Object.fromEntries(news.episodes.map((e) => [e.id, e.description]))), [news]);
  const changed = news.episodes.filter((e) => (edits[e.id] ?? e.description).trim() !== e.description);
  return (
    <div className="editor">
      <p className="muted">Rewrite what an episode should show. Name players or teams and a measure (points, rebounds, 3-pointers…); words like “over the stretch” make a trend, two names make a comparison, “share” makes a proportion.</p>
      {news.episodes.map((e, i) => (
        <label key={e.id} className="desc-edit">
          <span>{i + 1}. {e.title} <em className="muted small">({e.fact.kind} · {STAT_LABEL[e.fact.measure]} · {e.chart.kind})</em></span>
          <textarea rows={3} value={edits[e.id] ?? ''} onChange={(ev) => setEdits({ ...edits, [e.id]: ev.target.value })}
            className={(edits[e.id] ?? e.description).trim() !== e.description ? 'edited' : ''} />
        </label>
      ))}
      <div className="row">
        <button className="primary" disabled={!changed.length || busy} onClick={() => onApply(edits)}>
          {busy ? 'Revising…' : `Revise ${changed.length || ''} episode${changed.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </div>
  );
}

const KINDS: DataFact['kind'][] = ['value', 'comparison', 'trend', 'proportion'];
const CHART_KINDS: ChartKind[] = ['number', 'bar', 'line', 'pie'];
const COLORS = ['#2563eb', '#17a589', '#8e5ad6', '#f2a541', '#e4572e', '#0f172a'];

/** Process 6: data_facts_1* -> data_facts_2* and chart_settings_1, then execute/translate/compose -> chart_customized_news */
export function ChartEditor({ news, stats, busy, onApply }: {
  news: News; stats: BoxScoreRow[]; busy: boolean;
  onApply: (edits: { episodeId: string; fact: DataFact; settings: ChartSettings }[]) => void;
}) {
  const [sel, setSel] = useState(news.episodes[0]?.id);
  const [drafts, setDrafts] = useState<Record<string, { fact: DataFact; settings: ChartSettings }>>({});
  useEffect(() => { setDrafts({}); if (!news.episodes.some((e) => e.id === sel)) setSel(news.episodes[0]?.id); }, [news]);
  const ep = news.episodes.find((e) => e.id === sel);
  if (!ep) return null;
  const draft = drafts[ep.id] ?? { fact: ep.fact, settings: ep.settings };
  const set = (patch: Partial<{ fact: DataFact; settings: ChartSettings }>) => setDrafts({ ...drafts, [ep.id]: { ...draft, ...patch } });
  const subjects = stats.map((s) => s.player);
  const dirty = Object.keys(drafts);

  return (
    <div className="editor">
      <div className="tabs small-tabs">
        {news.episodes.map((e, i) => (
          <button key={e.id} className={e.id === sel ? 'active' : ''} onClick={() => setSel(e.id)}>{i + 1}{drafts[e.id] ? '•' : ''}</button>
        ))}
      </div>
      <h4>{ep.title}</h4>
      <div className="chart-edit">
        <div className="form">
          <fieldset>
            <legend>Data fact</legend>
            <label>Kind <select value={draft.fact.kind} onChange={(e) => set({ fact: { ...draft.fact, kind: e.target.value as DataFact['kind'] } })}>
              {KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
            <label>Measure <select value={draft.fact.measure} onChange={(e) => set({ fact: { ...draft.fact, measure: e.target.value as StatKey } })}>
              {STAT_KEYS.map((k) => <option key={k} value={k}>{STAT_LABEL[k]}</option>)}</select></label>
            <label>Scope <select value={draft.fact.scope} onChange={(e) => set({ fact: { ...draft.fact, scope: e.target.value as DataFact['scope'] } })}>
              <option value="episode">this episode's stretch</option><option value="game">whole game</option></select></label>
            <div className="subjects">Subjects
              {subjects.map((s) => (
                <label key={s} className="check"><input type="checkbox" checked={draft.fact.subjects.includes(s)}
                  onChange={(e) => set({ fact: { ...draft.fact, subjects: e.target.checked ? [...draft.fact.subjects, s] : draft.fact.subjects.filter((x) => x !== s) } })} />{s}</label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Chart settings</legend>
            <label>Chart <select value={draft.settings.kind ?? ''} onChange={(e) => set({ settings: { ...draft.settings, kind: (e.target.value || undefined) as ChartKind | undefined } })}>
              <option value="">auto (from fact)</option>{CHART_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
            <div className="swatches">Colour {COLORS.map((c) => (
              <button key={c} className={`swatch ${draft.settings.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ settings: { ...draft.settings, color: c } })} aria-label={c} />
            ))}</div>
            <label className="check"><input type="checkbox" checked={draft.settings.showLabels ?? true} onChange={(e) => set({ settings: { ...draft.settings, showLabels: e.target.checked } })} />Value labels</label>
            <label>Highlight <select value={draft.settings.highlight ?? ''} onChange={(e) => set({ settings: { ...draft.settings, highlight: e.target.value || undefined } })}>
              <option value="">none</option>{draft.fact.subjects.map((s) => <option key={s}>{s}</option>)}</select></label>
          </fieldset>
        </div>
        <div className="current-chart">
          <div className="muted small">Current chart</div>
          <ChartView spec={ep.chart} />
        </div>
      </div>
      <div className="row">
        <button className="primary" disabled={!dirty.length || busy}
          onClick={() => onApply(dirty.map((id) => ({ episodeId: id, fact: drafts[id].fact, settings: { ...drafts[id].settings, episode: news.episodes.find((e) => e.id === id)!.index } })))}>
          Apply to {dirty.length} chart{dirty.length === 1 ? '' : 's'}
        </button>
        <button disabled={!dirty.length} onClick={() => setDrafts({})}>Discard</button>
      </div>
    </div>
  );
}
