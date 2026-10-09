// Process 7: inspected_design + keyword → masked_images → embeddings → patch_relevance → relevance_heatmap → prompt_2 → generate (loop)
import { useEffect, useState } from 'react';
import type { Ctx } from './App.tsx';

interface Heatmap { imageId: string; keyword: string; grid: number; relevance: number[]; heatmapSvg: string; maskedSvgs: string[] }
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const STOP = new Set('a an the and or of with in on to for its it is by as at from into that this be are has have very'.split(' '));

export function InspectView({ s, run, call, busy }: Ctx) {
  const gens = s.generatedImages;
  const [imageId, setImageId] = useState<string | null>(gens.at(-1)?.id ?? null);
  const [heat, setHeat] = useState<Heatmap | null>(null);
  const [showMasks, setShowMasks] = useState(false);
  const img = gens.find((g) => g.id === imageId);
  const [prompt, setPrompt] = useState(img?.prompt ?? s.promptHistory.at(-1) ?? '');
  useEffect(() => { if (img) setPrompt(img.prompt); setHeat(null); }, [imageId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function inspect(keyword: string) {
    if (!img) return;
    const res = await call<Heatmap>(`Computing relevance of “${keyword}”`, '/api/p7/heatmap', { imageId: img.id, keyword });
    if (res) setHeat(res);
  }
  const tokens = (img?.prompt ?? '').split(/(\s+)/);
  const rounds = [...new Set(gens.map((g) => g.round))].reverse();

  return (
    <div className="cols">
      <section className="panel narrow">
        <h2>Generated designs</h2>
        {!gens.length && <p className="muted">Generate concepts in the thinking map first.</p>}
        {rounds.map((r) => (
          <div key={r}>
            <p className="small muted">Round {r}</p>
            <div className="thumbs pick">
              {gens.filter((g) => g.round === r).map((g) => (
                <figure key={g.id} className={g.id === imageId ? 'on' : ''} onClick={() => setImageId(g.id)}>
                  <img src={g.src} alt={g.name} /><figcaption>{g.name}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="panel wide">
        {img ? (
          <>
            <h2>{img.name}</h2>
            <p className="small muted">Click a keyword of the prompt to see which regions of the design relate to it.</p>
            <p className="prompt-tokens">
              {tokens.map((t, i) => {
                const w = t.replace(/[^\p{L}-]/gu, '');
                if (!w || STOP.has(w.toLowerCase()) || /\s/.test(t)) return <span key={i}>{t}</span>;
                return <button key={i} className={heat?.keyword === w ? 'kw on' : 'kw'} disabled={!!busy} onClick={() => inspect(w)}>{t}</button>;
              })}
            </p>
            <div className="heatwrap">
              <img className="heat" src={heat ? svgUrl(heat.heatmapSvg) : img.src} alt="design" />
              {heat && <div className="scale small"><span>low</span><span className="grad" /><span>high relevance to “{heat.keyword}”</span></div>}
            </div>
            {heat && (
              <>
                <button className="link" onClick={() => setShowMasks(!showMasks)}>{showMasks ? 'Hide' : 'Show'} masked images ({heat.maskedSvgs.length})</button>
                {showMasks && (
                  <div className="masks" style={{ gridTemplateColumns: `repeat(${heat.grid}, 1fr)` }}>
                    {heat.maskedSvgs.map((m, i) => <figure key={i}><img src={svgUrl(m)} alt="" /><figcaption>{heat.relevance[i].toFixed(2)}</figcaption></figure>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : <p className="muted">Select a generated design.</p>}
      </section>

      <aside className="sidebar">
        <div className="panel">
          <h3>Refine prompt</h3>
          <textarea rows={10} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          <button disabled={!!busy || prompt.trim().length < 5} onClick={() => run('Generating refined concepts', '/api/p4/generate', { prompt, n: 3 })}>Generate again</button>
          <p className="small muted">New rounds are added to the list; earlier rounds stay for comparison.</p>
          {s.promptHistory.length > 1 && (
            <details><summary className="small">Prompt history ({s.promptHistory.length})</summary>
              <ol className="small">{s.promptHistory.map((p, i) => <li key={i}><button className="link" onClick={() => setPrompt(p)}>restore</button> {p}</li>)}</ol>
            </details>
          )}
        </div>
      </aside>
    </div>
  );
}
