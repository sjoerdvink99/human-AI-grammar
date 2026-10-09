// story_links (artifact graph) shown as an arc diagram: pieces in narrative order, relations as labeled arcs.
import type { LinkRelation, StoryLink, StoryPiece } from '../../shared/types.ts';

export const RELATION_COLORS: Record<LinkRelation, string> = {
  sequence: '#3b82f6',
  cause: '#ef6c35',
  contrast: '#a855f7',
  elaboration: '#10b981',
  parallel: '#94a3b8',
};

export function StoryGraph({ pieces, links }: { pieces: StoryPiece[]; links: StoryLink[] }) {
  const gap = 46;
  const x = 70;
  const h = Math.max(60, pieces.length * gap + 10);
  const idx = new Map(pieces.map((p, i) => [p.id, i]));
  const visible = links.filter((l) => idx.has(l.from) && idx.has(l.to));
  const y = (i: number) => 22 + i * gap;
  return (
    <div className="story-graph">
      <svg width="100%" viewBox={`0 0 300 ${h}`}>
        {visible.map((l, k) => {
          const a = idx.get(l.from)!;
          const b = idx.get(l.to)!;
          const ry = Math.abs(b - a) * gap * 0.5;
          const rx = Math.min(ry, x - 6);
          const ya = y(a);
          const yb = y(b);
          return (
            <g key={k}>
              <path
                d={`M ${x} ${ya} A ${rx} ${ry} 0 0 ${a < b ? 0 : 1} ${x} ${yb}`}
                fill="none"
                stroke={RELATION_COLORS[l.relation]}
                strokeWidth={2}
                opacity={0.8}
              >
                <title>{`${l.from} ${l.relation} → ${l.to}`}</title>
              </path>
            </g>
          );
        })}
        {pieces.map((p, i) => (
          <g key={p.id}>
            <circle cx={x} cy={y(i)} r={7} fill="#fff" stroke="#334155" strokeWidth={2} />
            <text x={x + 16} y={y(i) + 4} fontSize={12} fill="#1e293b">
              {p.title.length > 30 ? p.title.slice(0, 29) + '…' : p.title}
            </text>
          </g>
        ))}
      </svg>
      <div className="legend">
        {(Object.keys(RELATION_COLORS) as LinkRelation[]).map((r) => (
          <span key={r}>
            <i style={{ background: RELATION_COLORS[r] }} /> {r}
          </span>
        ))}
      </div>
      <ul className="link-list">
        {visible.map((l, k) => (
          <li key={k}>
            <b>{pieces[idx.get(l.from)!].title}</b> <em style={{ color: RELATION_COLORS[l.relation] }}>{l.relation}</em> →{' '}
            <b>{pieces[idx.get(l.to)!].title}</b>
          </li>
        ))}
        {visible.length === 0 && <li className="muted">No narrative links</li>}
      </ul>
    </div>
  );
}
