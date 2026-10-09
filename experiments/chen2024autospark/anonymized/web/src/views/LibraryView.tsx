// Process 1: library records + images → concept keywords → curated → concept graph (r4).
import { useState } from 'react';
import type { ConceptGraph, KeywordCandidate } from '../../../shared/types';
import { post } from '../api';
import { useStore } from '../store';

const STAGES = ['not started', 'r3_1 extracted', 'r3_2 filtered', 'r3_3 normalized', 'r3_4 curated'];

export function LibraryView() {
  const { ws, update, run, busy, setTab } = useStore();
  const [filter, setFilter] = useState('');
  if (!ws) return null;
  const lib = ws.library;
  const selected = new Set(lib.selectedKeywords);

  const setKeywords = (keywords: KeywordCandidate[], stage: 1 | 2 | 3) =>
    update((w) => ({ ...w, library: { ...w.library, keywords, keywordStage: stage, selectedKeywords: keywords.map((k) => k.keyword), conceptGraph: stage < 3 ? null : w.library.conceptGraph } }));

  // model_1 extract → tool_1 select → model_1 modify run as one chain; the user then curates (human select).
  const prepare = async () => {
    const raw = await run('model_1 extract', 'Extracting concept keywords from records…', () => post<KeywordCandidate[]>('/api/p1/extract', { items: lib.items }));
    if (!raw) return;
    setKeywords(raw, 1);
    const filtered = await run('tool_1 select', 'Filtering keywords…', () => post<KeywordCandidate[]>('/api/p1/select', { keywords: raw }));
    if (!filtered) return;
    setKeywords(filtered, 2);
    await renormalize(filtered);
  };
  const renormalize = async (kws: KeywordCandidate[]) => {
    const norm = await run('model_1 modify', 'Merging synonyms and variants…', () => post<KeywordCandidate[]>('/api/p1/normalize', { keywords: kws }));
    if (norm) setKeywords(norm, 3);
  };

  const toggle = (k: string) =>
    update((w) => {
      const s = new Set(w.library.selectedKeywords);
      s.has(k) ? s.delete(k) : s.add(k);
      return { ...w, library: { ...w.library, selectedKeywords: [...s], keywordStage: 3 } };
    });

  const compose = async () => {
    const keywords = lib.keywords.filter((k) => selected.has(k.keyword)); // r3_4
    const graph = await run('tool_1 compose', 'Building concept graph…', () => post<ConceptGraph>('/api/p1/compose', { keywords, items: lib.items }));
    if (graph) {
      update((w) => ({ ...w, library: { ...w.library, keywordStage: 4, conceptGraph: graph } }));
      setTab('map');
    }
  };

  const shown = lib.keywords.filter((k) => k.keyword.includes(filter.toLowerCase()));

  return (
    <div className="library">
      <section className="panel lib-items">
        <h2>Reference library <span className="muted">({lib.items.length} items · r1 records + r2 images)</span></h2>
        <div className="lib-grid">
          {lib.items.map((it) => (
            <figure key={it.id} className="lib-card" title={it.description}>
              <img src={it.image} alt={it.title} />
              <figcaption>
                <strong>{it.title}</strong>
                <span className="muted">{it.creator} · {it.year} · {it.medium}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section className="panel lib-keywords">
        <h2>Concept vocabulary</h2>
        <p className="muted">Stage: {STAGES[lib.keywordStage]}</p>
        <div className="row">
          <button className="primary" disabled={!!busy} onClick={prepare}>{lib.keywords.length ? 'Re-extract keywords' : 'Extract keywords'}</button>
          {lib.keywordStage >= 2 && <button disabled={!!busy} onClick={() => renormalize(lib.keywords)}>Normalize again</button>}
        </div>
        {lib.keywords.length > 0 && (
          <>
            <div className="row">
              <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <button onClick={() => update((w) => ({ ...w, library: { ...w.library, selectedKeywords: w.library.keywords.map((k) => k.keyword) } }))}>All</button>
              <button onClick={() => update((w) => ({ ...w, library: { ...w.library, selectedKeywords: w.library.keywords.filter((k) => k.count > 1).map((k) => k.keyword) } }))}>Only shared</button>
              <button onClick={() => update((w) => ({ ...w, library: { ...w.library, selectedKeywords: [] } }))}>None</button>
            </div>
            <p className="muted">{selected.size} of {lib.keywords.length} keywords kept. Click to include or exclude.</p>
            <div className="chips">
              {shown.map((k) => (
                <button key={k.keyword} className={`chip ${selected.has(k.keyword) ? 'on' : 'off'}`} onClick={() => toggle(k.keyword)} title={`${k.count} item(s)`}>
                  {k.keyword} <span className="count">{k.count}</span>
                </button>
              ))}
            </div>
            <button className="primary" disabled={!!busy || lib.keywordStage < 3 || selected.size === 0} onClick={compose}>
              Build concept graph ({selected.size} concepts)
            </button>
          </>
        )}
        {lib.conceptGraph && (
          <p className="ok">
            Concept graph ready: {lib.conceptGraph.keywords.length} concepts, {lib.conceptGraph.links.length} links. <button onClick={() => setTab('map')}>Go to mind map →</button>
          </p>
        )}
      </section>
    </div>
  );
}
