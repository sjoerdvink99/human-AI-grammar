import type { StoryLinks, StoryPiece } from '../../../shared/types';

/** Node-link view of story_links: pieces stacked vertically, edges as arcs on the right. */
export function StoryGraph({ pieces, links }: { pieces: StoryPiece[]; links: StoryLinks }) {
  const rowH = 54;
  const nodeW = 170;
  const h = Math.max(60, pieces.length * rowH + 10);
  const pos = new Map(pieces.map((p, i) => [p.id, { x: 10, y: 10 + i * rowH }]));
  return (
    <svg className="graph" viewBox={`0 0 340 ${h}`} width="100%">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#64748b" />
        </marker>
      </defs>
      {links.edges.map((e, i) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        const y1 = a.y + 18;
        const y2 = b.y + 18;
        const bulge = 30 + Math.abs(y2 - y1) * 0.35;
        const x = a.x + nodeW;
        return (
          <g key={i}>
            <path d={`M ${x} ${y1} C ${x + bulge} ${y1}, ${x + bulge} ${y2}, ${x + 2} ${y2}`} fill="none" stroke="#64748b" markerEnd="url(#arrow)" />
            <text x={x + bulge * 0.8} y={(y1 + y2) / 2 + 4} fontSize="10" fill="#475569">
              {e.relation}
            </text>
          </g>
        );
      })}
      {pieces.map((p) => {
        const { x, y } = pos.get(p.id)!;
        return (
          <g key={p.id}>
            <rect x={x} y={y} width={nodeW} height={36} rx={6} fill="#eef2ff" stroke="#6366f1" />
            <text x={x + 8} y={y + 22} fontSize="11" fill="#1e1b4b">
              {p.id}: {p.title.length > 24 ? p.title.slice(0, 23) + '…' : p.title}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
