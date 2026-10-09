// Process 1: automotive_feedback + car_images → kansei_words_1..4 → semantic_network
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from './App.tsx';
import { ForceGraph, type GEdge, type GNode } from './ForceGraph.tsx';

export function NetworkView({ s, run, busy, goTo }: Ctx) {
  const k = s.kansei;
  const [minCount, setMinCount] = useState(1);
  const [topN, setTopN] = useState(80);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [showFeedback, setShowFeedback] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const base = k.kanseiWords4.length ? k.kanseiWords4 : k.kanseiWords3;
    setKept(new Set(base.map((w) => w.word)));
  }, [k.kanseiWords3, k.kanseiWords4]);

  const net = s.semanticNetwork;
  const graph = useMemo(() => {
    if (!net) return null;
    const nodes: GNode[] = [
      ...net.words.map((w): GNode => ({ id: `w:${w.word}`, label: w.word, kind: 'netword', size: w.count })),
      ...s.carImages.filter((c) => net.carEdges.some((e) => e.carId === c.id)).map((c): GNode => ({ id: `c:${c.id}`, label: c.name, kind: 'car', img: c.src })),
    ];
    const hl = (id: string) => selected === id;
    const edges: GEdge[] = [
      ...net.wordEdges.map((e) => ({ source: `w:${e.a}`, target: `w:${e.b}`, weight: e.weight, highlight: hl(`w:${e.a}`) || hl(`w:${e.b}`) })),
      ...net.carEdges.map((e) => ({ source: `w:${e.word}`, target: `c:${e.carId}`, weight: e.weight * 0.5, highlight: hl(`w:${e.word}`) || hl(`c:${e.carId}`) })),
    ];
    return { nodes, edges };
  }, [net, s.carImages, selected]);

  const selWord = selected?.startsWith('w:') ? selected.slice(2) : null;
  const selFeedback = selWord ? (k.kanseiWords4.find((w) => w.word === selWord)?.feedbackIds ?? []) : [];

  return (
    <div className="cols">
      <section className="panel narrow">
        <h2>Dataset</h2>
        <p className="muted">{s.feedback.length} customer reviews (automotive_feedback) · {s.carImages.length} car images</p>
        <div className="thumbs">
          {s.carImages.map((c) => <figure key={c.id}><img src={c.src} alt={c.name} /><figcaption>{c.name}</figcaption></figure>)}
        </div>
        <button className="link" onClick={() => setShowFeedback(!showFeedback)}>{showFeedback ? 'Hide' : 'Show'} reviews</button>
        {showFeedback && (
          <ul className="feedback">
            {s.feedback.map((f) => <li key={f.id}><b>{s.carImages.find((c) => c.id === f.carId)?.name}</b> {'★'.repeat(f.rating)} — {f.text}</li>)}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>Kansei words</h2>
        <div className="row">
          <label>min. mentions <input type="number" min={1} value={minCount} onChange={(e) => setMinCount(Number(e.target.value))} /></label>
          <label>keep top <input type="number" min={5} value={topN} onChange={(e) => setTopN(Number(e.target.value))} /></label>
        </div>
        <div className="row">
          <button disabled={!!busy} onClick={() => run('Extracting and refining Kansei words', '/api/p1/mine', { minCount, topN })}>
            {k.kanseiWords1.length ? 'Re-mine from reviews' : 'Mine Kansei words from reviews'}
          </button>
          {k.kanseiWords1.length > 0 && (
            <button className="secondary" disabled={!!busy} onClick={() => run('Re-filtering and refining', '/api/p1/refine', { minCount, topN })}>Re-filter & regenerate refinement</button>
          )}
        </div>
        {k.kanseiWords1.length > 0 && (
          <ol className="pipeline">
            <li>model extract: <b>{k.kanseiWords1.length}</b> raw words</li>
            <li>frequency filter: <b>{k.kanseiWords2.length}</b> kept</li>
            <li>model refinement: <b>{k.kanseiWords3.length}</b> canonical words — review below</li>
          </ol>
        )}
        {k.kanseiWords3.length > 0 && (
          <>
            <div className="row small">
              <button className="link" onClick={() => setKept(new Set(k.kanseiWords3.map((w) => w.word)))}>all</button>
              <button className="link" onClick={() => setKept(new Set())}>none</button>
              <span className="muted">{kept.size} selected</span>
            </div>
            <div className="wordlist">
              {k.kanseiWords3.map((w) => (
                <label key={w.word} className={kept.has(w.word) ? 'chip on' : 'chip'} title={w.variants?.length ? `merged: ${w.variants.join(', ')}` : ''}>
                  <input type="checkbox" checked={kept.has(w.word)} onChange={() => { const n = new Set(kept); n.has(w.word) ? n.delete(w.word) : n.add(w.word); setKept(n); }} />
                  {w.word} <small>{w.count}</small>
                </label>
              ))}
            </div>
            <button disabled={!!busy || kept.size < 2} onClick={() => run('Composing semantic network', '/api/p1/network', { kept: [...kept] })}>Build semantic network</button>
          </>
        )}
      </section>

      <section className="panel wide">
        <h2>Semantic network</h2>
        {!graph && <p className="muted">Mine and review Kansei words, then build the network. Words are linked when they co-occur in a review; words link to the cars whose reviews mention them.</p>}
        {graph && (
          <>
            <ForceGraph nodes={graph.nodes} edges={graph.edges} selected={selected} onSelect={setSelected} height={520} />
            {selWord && (
              <div className="detail">
                <b>{selWord}</b> in reviews:
                <ul className="feedback">{selFeedback.map((id) => <li key={id}>{s.feedback.find((f) => f.id === id)?.text}</li>)}</ul>
              </div>
            )}
            <button onClick={() => goTo('map')}>Continue to thinking map →</button>
          </>
        )}
      </section>
    </div>
  );
}
