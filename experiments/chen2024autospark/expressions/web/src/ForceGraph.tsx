// Generic node-link view (used for semantic_network and thinking_map). Static d3-force layout, draggable nodes.
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface GNode {
  id: string;
  label: string;
  kind: 'root' | 'word' | 'suggested' | 'image' | 'generated' | 'imported' | 'feature' | 'car' | 'netword';
  img?: string;
  size?: number;
  highlight?: 'focus' | 'path' | 'selected';
}
export interface GEdge { source: string; target: string; weight?: number; highlight?: boolean }

type P = { x: number; y: number };
interface SimNode extends SimulationNodeDatum { id: string; r: number }

const radius = (n: GNode) => n.kind === 'root' ? 34 : ['image', 'generated', 'imported', 'car'].includes(n.kind) ? 48 : n.kind === 'feature' ? 66 : n.kind === 'netword' ? 10 + (n.size ?? 1) * 3 : 42;

/** Radial tree targets: each subtree gets an angular sector proportional to its leaf count. */
function radialTargets(nodes: GNode[], edges: GEdge[], ring: number): Map<string, P> {
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of edges) {
    if (hasParent.has(e.target)) continue; // first parent wins
    hasParent.add(e.target);
    children.set(e.source, [...(children.get(e.source) ?? []), e.target]);
  }
  const leaves = new Map<string, number>();
  const count = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const c = (children.get(id) ?? []).reduce((s, k) => s + count(k, seen), 0);
    leaves.set(id, Math.max(1, c));
    return Math.max(1, c);
  };
  const roots = nodes.filter((n) => !hasParent.has(n.id)).map((n) => n.id);
  const seen = new Set<string>();
  roots.forEach((r) => count(r, seen));
  const out = new Map<string, P>();
  const place = (id: string, a0: number, a1: number, depth: number) => {
    const a = (a0 + a1) / 2;
    out.set(id, { x: Math.cos(a) * depth * ring, y: Math.sin(a) * depth * ring * 0.8 });
    let cur = a0;
    for (const k of children.get(id) ?? []) {
      if (out.has(k)) continue;
      const span = ((a1 - a0) * (leaves.get(k) ?? 1)) / (leaves.get(id) ?? 1);
      place(k, cur, cur + span, depth + 1);
      cur += span;
    }
  };
  const total = roots.reduce((s, r) => s + (leaves.get(r) ?? 1), 0);
  let cur = 0;
  for (const r of roots) {
    const span = (2 * Math.PI * (leaves.get(r) ?? 1)) / total;
    place(r, cur, cur + span, roots.length === 1 ? 0 : 1);
    cur += span;
  }
  return out;
}

export function ForceGraph({ nodes, edges, selected, onSelect, height = 560, radial = false }: {
  nodes: GNode[]; edges: GEdge[]; selected?: string | null; onSelect?: (id: string) => void; height?: number; radial?: boolean;
}) {
  const pos = useRef(new Map<string, P>());
  const [, setTick] = useState(0);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const key = useMemo(() => nodes.map((n) => n.id).join(',') + '|' + edges.length, [nodes, edges]);

  useEffect(() => {
    const parentOf = new Map(edges.map((e) => [e.target, e.source]));
    const targets = radial ? radialTargets(nodes, edges, 170) : null;
    const simNodes: SimNode[] = nodes.map((n) => {
      const p = targets?.get(n.id) ?? pos.current.get(n.id) ?? pos.current.get(parentOf.get(n.id) ?? '') ?? { x: 0, y: 0 };
      const known = !!targets || pos.current.has(n.id);
      return { id: n.id, r: radius(n), x: p.x + (known ? 0 : (Math.random() - 0.5) * 80), y: p.y + (known ? 0 : (Math.random() - 0.5) * 80), fx: n.kind === 'root' ? 0 : undefined, fy: n.kind === 'root' ? 0 : undefined };
    });
    const ids = new Set(simNodes.map((n) => n.id));
    const links: { source: string | SimNode; target: string | SimNode }[] = edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ source: e.source, target: e.target }));
    const sim = forceSimulation(simNodes)
      .force('link', forceLink(links).id((d) => (d as SimNode).id).distance((l) => 40 + (l.source as unknown as SimNode).r + (l.target as unknown as SimNode).r).strength(0.6))
      .force('charge', forceManyBody().strength(targets ? -120 : -260))
      .force('collide', forceCollide<SimNode>().radius((d) => d.r + 4).strength(0.9))
      .force('x', forceX<SimNode>((d) => targets?.get(d.id)?.x ?? 0).strength(targets ? 0.25 : 0.03))
      .force('y', forceY<SimNode>((d) => targets?.get(d.id)?.y ?? 0).strength(targets ? 0.25 : 0.05))
      .stop();
    if (!targets) sim.force('center', forceCenter(0, 0).strength(0.05));
    sim.tick(250);
    pos.current = new Map(simNodes.map((n) => [n.id, { x: n.x!, y: n.y! }]));
    setTick((t) => t + 1);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const pts = nodes.map((n) => pos.current.get(n.id)).filter(Boolean) as P[];
  const pad = 70;
  const minX = Math.min(...pts.map((p) => p.x), 0) - pad, maxX = Math.max(...pts.map((p) => p.x), 0) + pad;
  const minY = Math.min(...pts.map((p) => p.y), 0) - pad, maxY = Math.max(...pts.map((p) => p.y), 0) + pad;

  const toLocal = (e: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  };

  return (
    <svg ref={svgRef} className="graph" viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} style={{ height }}
      onPointerMove={(e) => { if (!drag.current) return; const p = toLocal(e); pos.current.set(drag.current.id, { x: p.x - drag.current.dx, y: p.y - drag.current.dy }); setTick((t) => t + 1); }}
      onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)}>
      {edges.map((e, i) => {
        const a = pos.current.get(e.source), b = pos.current.get(e.target);
        if (!a || !b) return null;
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={e.highlight ? 'edge hl' : 'edge'} strokeWidth={e.weight ? Math.min(6, 0.8 + e.weight) : undefined} />;
      })}
      {nodes.map((n) => {
        const p = pos.current.get(n.id);
        if (!p) return null;
        const cls = `node ${n.kind} ${n.highlight ?? ''} ${selected === n.id ? 'sel' : ''}`;
        const handlers = {
          onPointerDown: (e: React.PointerEvent) => { const q = toLocal(e); drag.current = { id: n.id, dx: q.x - p.x, dy: q.y - p.y }; },
          onClick: () => onSelect?.(n.id),
        };
        if (n.img) {
          const w = 84, h = 50;
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} className={cls} {...handlers}>
              <rect x={-w / 2 - 3} y={-h / 2 - 3} width={w + 6} height={h + 18} rx={6} className="frame" />
              <image href={n.img} x={-w / 2} y={-h / 2} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
              <text y={h / 2 + 11} textAnchor="middle" className="cap">{n.label.slice(0, 18)}</text>
              <title>{n.label}</title>
            </g>
          );
        }
        if (n.kind === 'feature') {
          const text = n.label.length > 26 ? n.label.slice(0, 25) + '…' : n.label;
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} className={cls} {...handlers}>
              <rect x={-70} y={-12} width={140} height={24} rx={4} />
              <text textAnchor="middle" dy={4}>{text}</text>
              <title>{n.label}</title>
            </g>
          );
        }
        const r = radius(n);
        return (
          <g key={n.id} transform={`translate(${p.x},${p.y})`} className={cls} {...handlers}>
            {n.kind === 'netword' || n.kind === 'root' ? <circle r={r} /> : <rect x={-r * 1.6} y={-14} width={r * 3.2} height={28} rx={14} />}
            <text textAnchor="middle" dy={n.kind === 'netword' ? r + 12 : 4}>{n.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
