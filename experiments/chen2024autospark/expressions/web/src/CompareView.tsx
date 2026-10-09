// Process 6: comparison_mode → image_embeddings → comparison_layout → inspected_image
import { useState } from 'react';
import type { CarImage, ComparisonMode, LayoutPoint } from '../../shared/types.ts';
import type { Ctx } from './App.tsx';

const MODES: [ComparisonMode, string, string][] = [
  ['similarity', 'Overall similarity', 'PCA of the 16-scale impression embeddings'],
  ['style', 'Style axes', 'classic↔modern × calm↔sporty'],
  ['feeling', 'Feeling axes', 'economical↔luxurious × intimidating↔friendly'],
];

interface Layout { mode: ComparisonMode; points: LayoutPoint[]; xLabel: string; yLabel: string }

export function CompareView({ s, call, busy }: Ctx) {
  const [mode, setMode] = useState<ComparisonMode | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  const images = new Map<string, CarImage>([...s.carImages, ...s.generatedImages].map((i) => [i.id, i]));
  const count = s.recommendedImages.length + s.generatedImages.length;

  async function choose(m: ComparisonMode) {
    setMode(m);
    const res = await call<Layout>('Embedding images and computing layout', '/api/p6/layout', { mode: m });
    if (res) setLayout(res);
  }
  const W = 900, H = 560, pad = 60, tw = 92, th = 55;
  const insp = inspected ? images.get(inspected) : null;
  const gen = insp && s.generatedImages.find((g) => g.id === insp.id);

  return (
    <div className="cols">
      <section className="panel wide">
        <h2>Compare references and generated concepts</h2>
        <p className="muted small">{s.recommendedImages.length} recommended references · {s.generatedImages.length} generated concepts</p>
        <div className="row">
          {MODES.map(([m, label, hint]) => (
            <button key={m} className={mode === m ? 'toggle on' : 'toggle'} disabled={!!busy || !count} onClick={() => choose(m)} title={hint}>{label}</button>
          ))}
        </div>
        {!count && <p className="muted">Recommend references and generate concepts in the thinking map first.</p>}
        {layout && (
          <svg className="scatter" viewBox={`0 0 ${W} ${H}`}>
            <rect x={pad} y={pad / 2} width={W - pad * 1.5} height={H - pad * 1.5} className="plotbg" />
            <text x={W / 2} y={H - 8} textAnchor="middle" className="axis">{layout.xLabel}</text>
            <text transform={`translate(16,${H / 2}) rotate(-90)`} textAnchor="middle" className="axis">{layout.yLabel}</text>
            {layout.points.map((p) => {
              const img = images.get(p.id);
              if (!img) return null;
              const x = pad + tw / 2 + p.x * (W - pad * 1.5 - tw), y = pad / 2 + th / 2 + (1 - p.y) * (H - pad * 1.5 - th);
              return (
                <g key={p.id} transform={`translate(${x - tw / 2},${y - th / 2})`} className={`pt ${p.group} ${inspected === p.id ? 'sel' : ''}`} onClick={() => setInspected(p.id)}>
                  <rect width={tw} height={th} rx={4} />
                  <image href={img.src} width={tw} height={th} />
                  <title>{img.name}</title>
                </g>
              );
            })}
          </svg>
        )}
        {layout && <div className="legend small"><span className="lg image">recommended reference</span><span className="lg generated">generated concept</span></div>}
      </section>
      <aside className="sidebar">
        {insp ? (
          <div className="panel">
            <h3>{insp.name}</h3>
            <img className="big" src={insp.src} alt={insp.name} />
            {gen && <p className="small"><b>Prompt:</b> {gen.prompt}</p>}
            {!gen && <p className="small muted">Dataset reference · score {s.recommendedImages.find((r) => r.imageId === insp.id)?.score.toFixed(2)}</p>}
          </div>
        ) : <p className="panel muted">Pick a comparison mode, then click an image in the layout to inspect it.</p>}
      </aside>
    </div>
  );
}
