// Process 2: evaluation_keywords (human specify) → image_ratings → rating_distribution,
// brushed into rating_range (human select) → filtered_images → browser_2.
import { useRef, useState } from 'react';
import { histogram } from '../lib/details';

interface Props {
  disabled: boolean;
  keywords: string[];
  onKeywordsChange: (k: string[]) => void;
  onEvaluate: () => void;
  loading: boolean;
  error: string | null;
  evaluationTexts: string[];
  ratings: Record<string, number> | null;
  range: [number, number] | null;
  onRangeChange: (r: [number, number] | null) => void;
  filteredCount: number;
}

const W = 260;
const H = 90;

export function EvaluationPanel(p: Props) {
  const [draft, setDraft] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const values = p.ratings ? Object.values(p.ratings) : [];
  const h = histogram(values, 18);
  const maxC = Math.max(1, ...h.counts);
  const toX = (v: number) => ((v - h.lo) / (h.hi - h.lo)) * W;
  const toV = (x: number) => h.lo + (Math.max(0, Math.min(W, x)) / W) * (h.hi - h.lo);

  const add = () => {
    const ks = draft.split(',').map((s) => s.trim()).filter(Boolean);
    if (ks.length) p.onKeywordsChange([...new Set([...p.keywords, ...ks])]);
    setDraft('');
  };
  const px = (e: React.PointerEvent) => e.clientX - svgRef.current!.getBoundingClientRect().left;

  return (
    <section className="panel">
      <h3>Evaluate images</h3>
      <p className="hint">Rate every image against words such as “beautiful”, “realistic”, “dark”.</p>
      <div className="row">
        <input value={draft} placeholder="evaluation keyword…" disabled={p.disabled}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add} disabled={p.disabled || !draft.trim()}>Add</button>
      </div>
      <div className="chips">
        {p.keywords.map((k) => (
          <span key={k} className="chip">
            {k}
            <button className="x" onClick={() => p.onKeywordsChange(p.keywords.filter((x) => x !== k))}>×</button>
          </span>
        ))}
      </div>
      <button className="primary" disabled={p.disabled || !p.keywords.length || p.loading} onClick={p.onEvaluate}>
        {p.loading ? 'Rating…' : 'Rate images'}
      </button>
      {p.error && <div className="error">{p.error}</div>}
      {p.evaluationTexts.length > 0 && (
        <div className="hint">Compared with: {p.evaluationTexts.map((t) => `“${t}”`).join(', ')}</div>
      )}
      {p.ratings && (
        <div className="hist">
          <div className="hint">Rating distribution — drag to filter the map</div>
          <svg ref={svgRef} width={W} height={H + 16} style={{ cursor: 'crosshair', touchAction: 'none' }}
            onPointerDown={(e) => { (e.currentTarget as Element).setPointerCapture(e.pointerId); const x = px(e); setDrag([x, x]); }}
            onPointerMove={(e) => drag && setDrag([drag[0], px(e)])}
            onPointerUp={() => {
              if (!drag) return;
              const [a, b] = [Math.min(...drag), Math.max(...drag)];
              setDrag(null);
              p.onRangeChange(b - a < 3 ? null : [toV(a), toV(b)]);
            }}>
            {h.counts.map((c, i) => {
              const bw = W / h.counts.length;
              const lo = h.lo + (i / h.counts.length) * (h.hi - h.lo);
              const hi = lo + (h.hi - h.lo) / h.counts.length;
              const inRange = !p.range || (hi >= p.range[0] && lo <= p.range[1]);
              return <rect key={i} x={i * bw + 1} y={H - (c / maxC) * H} width={bw - 2} height={(c / maxC) * H}
                fill={inRange ? '#2a9d8f' : '#cfd8dc'} />;
            })}
            {p.range && !drag && (
              <rect x={toX(p.range[0])} y={0} width={toX(p.range[1]) - toX(p.range[0])} height={H} className="brush" />
            )}
            {drag && <rect x={Math.min(...drag)} y={0} width={Math.abs(drag[1] - drag[0])} height={H} className="brush" />}
            <text x={0} y={H + 13} className="axis">{h.lo.toFixed(2)}</text>
            <text x={W} y={H + 13} textAnchor="end" className="axis">{h.hi.toFixed(2)}</text>
            <text x={W / 2} y={H + 13} textAnchor="middle" className="axis">similarity</text>
          </svg>
          {p.range && (
            <div className="row">
              <span className="hint">{p.filteredCount} images in [{p.range[0].toFixed(2)}, {p.range[1].toFixed(2)}]</span>
              <button onClick={() => p.onRangeChange(null)}>Clear filter</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
