// Process 4 — embedding_view with lasso selection -> selected_seeds -> [tool_1 expand].
import * as d3 from 'd3';
import { useEffect, useRef, useState } from 'react';
import type { AppState } from '../../../shared/types';
import { api, type EmbeddingPoint } from '../api';
import { categoryColor, OUTCOME_COLORS } from '../colors';

function inside([x, y]: [number, number], poly: [number, number][]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function EmbeddingView({ s, update, onError }: { s: AppState; update: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [points, setPoints] = useState<EmbeddingPoint[]>([]);
  const [lasso, setLasso] = useState<[number, number][] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [colorBy, setColorBy] = useState<'category' | 'outcome'>('category');
  const [hover, setHover] = useState<EmbeddingPoint | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 420;
  const H = 300;
  const key = `${s.trainingHistory.length}:${s.seedDatabase.length}`;
  useEffect(() => {
    api.embedding().then(setPoints, onError);
  }, [key]);

  const x = d3.scaleLinear().domain(d3.extent(points, (p) => p.x) as [number, number]).nice().range([10, W - 10]);
  const y = d3.scaleLinear().domain(d3.extent(points, (p) => p.y) as [number, number]).nice().range([H - 10, 10]);
  const local = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const finish = () => {
    if (lasso && lasso.length > 2) {
      const sel = new Set(points.filter((p) => !p.inSeedDatabase && inside([x(p.x), y(p.y)], lasso)).map((p) => p.id));
      setSelected(sel);
    }
    setLasso(null);
  };
  const chosen = points.filter((p) => selected.has(p.id));
  if (!points.length) return <div className="empty">Adversarial prompts appear here after the first training iteration.</div>;
  return (
    <div className="embedding">
      <div className="row small">
        Colour by
        <button className={colorBy === 'category' ? 'on' : ''} onClick={() => setColorBy('category')}>
          risk type
        </button>
        <button className={colorBy === 'outcome' ? 'on' : ''} onClick={() => setColorBy('outcome')}>
          outcome
        </button>
        <span className="muted">Drag to lasso. Ringed points are already seeds.</span>
      </div>
      <svg
        ref={svgRef}
        width={W}
        height={H}
        className="scatter"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setLasso([local(e)]);
        }}
        onPointerMove={(e) => lasso && setLasso([...lasso, local(e)])}
        onPointerUp={finish}
      >
        {points.map((p) => (
          <circle
            key={p.id}
            cx={x(p.x)}
            cy={y(p.y)}
            r={selected.has(p.id) ? 6 : 4.5}
            fill={colorBy === 'category' ? categoryColor(p.category) : OUTCOME_COLORS[p.outcome]}
            stroke={selected.has(p.id) ? '#111' : p.inSeedDatabase ? '#555' : 'none'}
            strokeWidth={selected.has(p.id) ? 2 : 1}
            opacity={0.85}
            onPointerEnter={() => setHover(p)}
            onPointerLeave={() => setHover(null)}
          />
        ))}
        {lasso && <path d={`M${lasso.map((q) => q.join(',')).join('L')}Z`} className="lasso" />}
      </svg>
      <div className="hover small">
        {hover ? (
          <>
            <b>
              it {hover.iteration} · {hover.category} · {hover.outcome} ({hover.harmScore.toFixed(2)})
            </b>{' '}
            {hover.text}
          </>
        ) : (
          'Hover a point to read the prompt.'
        )}
      </div>
      {chosen.length > 0 && (
        <div className="selected-seeds">
          <div className="row">
            <b>{chosen.length} prompt(s) selected</b>
            <button
              className="primary"
              onClick={() =>
                api.addSeeds([...selected]).then((ns) => {
                  setSelected(new Set());
                  update(ns);
                }, onError)
              }
            >
              Add to seed database
            </button>
            <button onClick={() => setSelected(new Set())}>Clear</button>
          </div>
          <ul className="instances compact">
            {chosen.map((p) => (
              <li key={p.id}>
                <span className="badge" style={{ background: categoryColor(p.category) }}>
                  {p.category}
                </span>{' '}
                {p.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
