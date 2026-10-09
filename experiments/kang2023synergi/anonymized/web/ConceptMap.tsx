// r13_2 concept map. Process 3: click a node → r15 (single selection).
// Process 4: shift/⌘-click nodes → r18 (multi-selection), then "Add to board" (human compose).
import { useMemo } from 'react';
import type { ConceptMap as CM } from '../shared/types';
import { forceLayout, PALETTE, strongestEdges } from './layout';

const W = 640, H = 440;

interface Props {
  map: CM;
  focused: string | null;           // r15
  picked: Set<string>;              // r18
  onFocus: (id: string) => void;
  onTogglePick: (id: string) => void;
  onBoardIds: Set<string>;
}

export function ConceptMap({ map, focused, picked, onFocus, onTogglePick, onBoardIds }: Props) {
  const shown = useMemo(() => strongestEdges(map.edges), [map]);
  const pos = useMemo(() => forceLayout({ nodes: map.nodes, edges: shown }, W, H), [map, shown]);
  const maxW = Math.max(...shown.map((e) => e.weight), 1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="graph concept-map">
      {map.clusters.map((c) => {
        const pts = c.nodeIds.map((id) => pos.get(id)!).filter(Boolean);
        if (!pts.length) return null;
        const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
        const top = Math.min(...pts.map((p) => p.y));
        return (
          <text key={`cl${c.cluster}`} x={cx} y={Math.max(14, top - 26)} className="cluster-label" fill={PALETTE[c.cluster % PALETTE.length]}>
            {c.label ?? '…'}
          </text>
        );
      })}
      {shown.map((e) => {
        const a = pos.get(e.source), b = pos.get(e.target);
        if (!a || !b) return null;
        const hot = focused && (e.source === focused || e.target === focused);
        return <line key={`${e.source}|${e.target}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={hot ? 'edge hot' : 'edge'} strokeWidth={0.6 + 2.5 * (e.weight / maxW)} />;
      })}
      {map.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const r = 6 + 12 * (n.weight ?? 0.5);
        const col = PALETTE[(n.cluster ?? 0) % PALETTE.length];
        const cls = ['node', focused === n.id ? 'focused' : '', picked.has(n.id) ? 'picked' : ''].join(' ');
        return (
          <g key={n.id} transform={`translate(${p.x},${p.y})`} className={cls}
            onClick={(ev) => (ev.shiftKey || ev.metaKey || ev.ctrlKey ? onTogglePick(n.id) : onFocus(n.id))}>
            <title>{`${n.label} — relevance ${(n.weight ?? 0).toFixed(2)}`}</title>
            <circle r={r} fill={col} fillOpacity={0.25 + 0.6 * (n.weight ?? 0.5)} stroke={col} />
            {onBoardIds.has(n.id) && <circle r={r + 4} className="on-board" />}
            <text y={r + 12} textAnchor="middle">{n.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
