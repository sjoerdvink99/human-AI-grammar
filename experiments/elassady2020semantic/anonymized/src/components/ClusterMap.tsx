import { useMemo, useRef, useState } from 'react';
import { clusterColor } from '../lib/colors';
import { clusterOf } from '../lib/cluster';
import type { ClusterTree, Doc, Point, Suggestion } from '../lib/types';

interface Props {
  docs: Doc[];
  points: Point[]; // r7
  tree: ClusterTree; // r8
  xLabel: string;
  selection: string[]; // r17
  onSelect: (ids: string[]) => void; // [human select]
  suggestion: Suggestion | null; // r21 → r22 highlight
}

const W = 640;
const H = 460;
const PAD = 28;

function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** [tool_4 translate] r8 + r7 → r11: the cluster map. */
export function ClusterMap({ docs, points, tree, xLabel, selection, onSelect, suggestion }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);
  const of = useMemo(() => clusterOf(tree), [tree]);
  const sel = new Set(selection);
  const sx = (x: number) => PAD + x * (W - 2 * PAD);
  const sy = (y: number) => PAD + (1 - y) * (H - 2 * PAD);
  const pos = points.map((p) => [sx(p.x), sy(p.y)] as [number, number]);

  const centroids = new Map<number, [number, number]>();
  for (const c of tree.clusters) {
    const idx = docs.map((d, i) => (of.get(d.id) === c.id ? i : -1)).filter((i) => i >= 0);
    if (idx.length) centroids.set(c.id, [idx.reduce((s, i) => s + pos[i][0], 0) / idx.length, idx.reduce((s, i) => s + pos[i][1], 0) / idx.length]);
  }

  function local(e: React.MouseEvent): [number, number] {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  }

  function endBrush() {
    if (!brush) return;
    const [xa, xb] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
    const [ya, yb] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
    if (xb - xa > 3 || yb - ya > 3) {
      const hit = docs.filter((_, i) => pos[i][0] >= xa && pos[i][0] <= xb && pos[i][1] >= ya && pos[i][1] <= yb).map((d) => d.id);
      onSelect(brush.add ? [...new Set([...selection, ...hit])] : hit);
    } else if (!brush.add) onSelect([]);
    setBrush(null);
  }

  const sIdx = suggestion ? docs.findIndex((d) => d.id === suggestion.docId) : -1;
  const target = suggestion ? centroids.get(suggestion.to) : undefined;

  return (
    <div className="map-wrap">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="map"
        onMouseDown={(e) => {
          const [x, y] = local(e);
          setBrush({ x0: x, y0: y, x1: x, y1: y, add: e.shiftKey });
        }}
        onMouseMove={(e) => brush && setBrush({ ...brush, x1: local(e)[0], y1: local(e)[1] })}
        onMouseUp={endBrush}
        onMouseLeave={() => (setHover(null), endBrush())}
      >
        <rect x={0} y={0} width={W} height={H} fill="transparent" />
        {tree.clusters.map((c) => {
          const h = hull(docs.map((d, i) => (of.get(d.id) === c.id ? pos[i] : null)).filter((p): p is [number, number] => !!p));
          return h.length >= 3 ? (
            <polygon key={c.id} points={h.map((p) => p.join(',')).join(' ')} fill={clusterColor(c.id)} fillOpacity={0.1}
              stroke={clusterColor(c.id)} strokeOpacity={0.4} strokeWidth={10} strokeLinejoin="round" />
          ) : null;
        })}
        {sIdx >= 0 && target && (
          <line x1={pos[sIdx][0]} y1={pos[sIdx][1]} x2={target[0]} y2={target[1]} stroke="#111" strokeDasharray="4 4" markerEnd="url(#arrow)" />
        )}
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="#111" />
          </marker>
        </defs>
        {docs.map((d, i) => {
          const cid = of.get(d.id) ?? -1;
          return (
            <circle
              key={d.id}
              cx={pos[i][0]}
              cy={pos[i][1]}
              r={sel.has(d.id) ? 7 : 5.5}
              fill={clusterColor(cid)}
              stroke={sel.has(d.id) ? '#111' : '#fff'}
              strokeWidth={sel.has(d.id) ? 2 : 1}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (e.shiftKey) onSelect(sel.has(d.id) ? selection.filter((x) => x !== d.id) : [...selection, d.id]);
                else onSelect(sel.has(d.id) && selection.length === 1 ? [] : [d.id]);
              }}
            />
          );
        })}
        {sIdx >= 0 && <circle cx={pos[sIdx][0]} cy={pos[sIdx][1]} r={13} fill="none" stroke="#111" strokeWidth={2} className="pulse-ring" />}
        {brush && (
          <rect x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)}
            height={Math.abs(brush.y1 - brush.y0)} fill="#4e79a7" fillOpacity={0.08} stroke="#4e79a7" strokeDasharray="3 3" />
        )}
        <text x={W - PAD} y={H - 6} textAnchor="end" className="axis-label">{xLabel} →</text>
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: `${(pos[hover][0] / W) * 100}%`, top: `${(pos[hover][1] / H) * 100}%` }}>
          <div className="muted small">
            {docs[hover].id} · {tree.clusters.find((c) => c.id === of.get(docs[hover].id))?.name}
          </div>
          {docs[hover].text}
          <div className="muted small">
            {Object.entries(docs[hover].attrs).map(([k, v]) => `${k} ${v}`).join(' · ')}
          </div>
        </div>
      )}
      <ul className="legend">
        {tree.clusters.map((c) => (
          <li key={c.id}>
            <button className="link" title="Select all documents in this cluster" onClick={() => onSelect(c.docIds)}>
              <span className="swatch" style={{ background: clusterColor(c.id) }} />
              {c.name} <span className="muted">({c.docIds.length})</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
