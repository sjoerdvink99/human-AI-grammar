// interpretation_view / group_interpretation: layered node-link view of explanation paths.
import { useMemo, useState } from 'react';
import type { InterpretivePath } from '../../../shared/types.ts';
import { TYPE_COLORS, useApp } from '../state.tsx';

const samePath = (p: InterpretivePath | null, q: InterpretivePath) => !!p && p.edgeIds.join() === q.edgeIds.join();

interface Props {
  paths: InterpretivePath[];
  selected?: InterpretivePath | null;
  onSelect?: (p: InterpretivePath) => void;
  height?: number;
  width?: number;
  highlightNodes?: Set<string>;
}

export function PathGraph({ paths, selected, onSelect, height = 340, width = 560, highlightNodes }: Props) {
  const { nodeById } = useApp();
  const [hover, setHover] = useState<InterpretivePath | null>(null);

  const layout = useMemo(() => {
    if (!paths.length) return null;
    const source = paths[0].a;
    const ends = Array.from(new Set(paths.map((p) => p.b)));
    const xs = new Map<string, number[]>();
    const order: string[] = [];
    for (const p of paths)
      p.nodes.forEach((n, i) => {
        if (n === source || ends.includes(n)) return;
        if (!xs.has(n)) {
          xs.set(n, []);
          order.push(n);
        }
        xs.get(n)!.push(i / (p.nodes.length - 1));
      });
    const pos = new Map<string, { x: number; y: number }>();
    const padX = 70;
    const padY = 26;
    const X = (f: number) => padX + f * (width - 2 * padX);
    pos.set(source, { x: X(0), y: height / 2 });
    ends.forEach((e, i) => pos.set(e, { x: X(1), y: ends.length === 1 ? height / 2 : padY + (i * (height - 2 * padY)) / (ends.length - 1) }));
    const cols = new Map<number, string[]>();
    for (const n of order) {
      const avg = xs.get(n)!.reduce((s, x) => s + x, 0) / xs.get(n)!.length;
      const col = Math.round(avg * 6) / 6; // snap to 1/6 grid
      if (!cols.has(col)) cols.set(col, []);
      cols.get(col)!.push(n);
    }
    for (const [col, ns] of cols)
      ns.forEach((n, i) => pos.set(n, { x: X(col), y: ns.length === 1 ? height / 2 : padY + (i * (height - 2 * padY)) / (ns.length - 1) }));
    const edges = new Map<string, { u: string; v: string; rel: string; score: number }>();
    for (const p of paths)
      p.edgeIds.forEach((id, i) => {
        const e = edges.get(id);
        if (!e || e.score < p.score) edges.set(id, { u: p.nodes[i], v: p.nodes[i + 1], rel: p.relations[i], score: p.score });
      });
    return { pos, edges: [...edges.entries()], source, ends };
  }, [paths, width, height]);

  if (!layout) return <div className="empty">No explanation paths.</div>;
  const focus = hover ?? selected ?? null;
  const focusEdges = new Set(focus?.edgeIds ?? []);
  const focusNodes = new Set(focus?.nodes ?? []);
  const maxScore = Math.max(...paths.map((p) => p.score));

  return (
    <svg width={width} height={height} className="pathgraph">
      {layout.edges.map(([id, e]) => {
        const a = layout.pos.get(e.u)!;
        const b = layout.pos.get(e.v)!;
        const on = focusEdges.has(id);
        const mx = (a.x + b.x) / 2;
        return (
          <g key={id}>
            <path
              d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`}
              fill="none"
              stroke={on ? '#c0392b' : '#9aa5b1'}
              strokeOpacity={focus && !on ? 0.25 : 0.85}
              strokeWidth={on ? 3 : 0.8 + 2.5 * (e.score / maxScore)}
            />
            {(on || (!focus && layout.edges.length <= 6)) && (
              <text x={mx} y={(a.y + b.y) / 2 - 4} className="edge-label" textAnchor="middle">
                {e.rel.replace(/_/g, ' ')}
              </text>
            )}
          </g>
        );
      })}
      {[...layout.pos.entries()].map(([id, p]) => {
        const n = nodeById.get(id);
        const endpoint = id === layout.source || layout.ends.includes(id);
        const dim = focus && !focusNodes.has(id);
        return (
          <g key={id} transform={`translate(${p.x},${p.y})`} opacity={dim ? 0.35 : 1}>
            <circle r={endpoint ? 9 : 6} fill={TYPE_COLORS[n?.type ?? 'Gene']} stroke={highlightNodes?.has(id) ? '#111' : '#fff'} strokeWidth={highlightNodes?.has(id) ? 2.5 : 1.5}>
              <title>{`${n?.name ?? id} (${n?.type})`}</title>
            </circle>
            <text
              x={id === layout.source ? -12 : endpoint ? 12 : 0}
              y={endpoint ? 4 : -10}
              textAnchor={id === layout.source ? 'end' : endpoint ? 'start' : 'middle'}
              className={endpoint ? 'node-label strong' : 'node-label'}
            >
              {truncate(n?.name ?? id, 22)}
            </text>
          </g>
        );
      })}
      {/* invisible hit areas per path for hover/select */}
      {onSelect &&
        paths.map((p, i) => (
          <polyline
            key={i}
            points={p.nodes.map((n) => `${layout.pos.get(n)!.x},${layout.pos.get(n)!.y}`).join(' ')}
            fill="none"
            stroke="transparent"
            strokeWidth={8}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHover(p)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onSelect(p)}
          />
        ))}
    </svg>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function PathText({ path }: { path: InterpretivePath }) {
  const { nodeById } = useApp();
  return (
    <span className="pathtext">
      {path.nodes.map((n, i) => (
        <span key={i}>
          <span className="pnode" style={{ color: TYPE_COLORS[nodeById.get(n)?.type ?? 'Gene'] }}>
            {nodeById.get(n)?.name ?? n}
          </span>
          {i < path.relations.length && <span className="prel"> {path.directions[i] === 1 ? '—' : '←'}{path.relations[i].replace(/_/g, ' ')}{path.directions[i] === 1 ? '→' : '—'} </span>}
        </span>
      ))}
    </span>
  );
}

export function PathList({ paths, selected, onSelect }: { paths: InterpretivePath[]; selected?: InterpretivePath | null; onSelect?: (p: InterpretivePath) => void }) {
  const max = Math.max(...paths.map((p) => p.score), 1e-9);
  return (
    <ol className="pathlist">
      {paths.map((p, i) => (
        <li key={i} className={samePath(selected ?? null, p) ? 'sel' : ''} onClick={() => onSelect?.(p)} style={{ cursor: onSelect ? 'pointer' : undefined }}>
          <span className="bar" style={{ width: `${(48 * p.score) / max}px` }} title={`path score ${p.score.toFixed(3)}`} />
          <PathText path={p} />
        </li>
      ))}
    </ol>
  );
}

export function Legend() {
  return (
    <div className="legend">
      {Object.entries(TYPE_COLORS).map(([t, c]) => (
        <span key={t}>
          <i style={{ background: c }} />
          {t.replace(/([a-z])([A-Z])/g, '$1 $2')}
        </span>
      ))}
    </div>
  );
}

export { samePath };
