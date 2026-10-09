// Second half of [tool translate]: draws a laid-out graph as SVG (r8, r15, r21, r28, r33).
import type { Layout, LaidOutNode } from '../../shared/graph.ts';

export const BRANCH_COLORS = ['#2f6fdb', '#d9572b', '#1f9d74', '#9b4dca', '#c99a06', '#d03f7e', '#178ca4', '#6b7a1f'];

export function colorFor(treeIndex: number): string {
  return treeIndex < 0 ? '#2b2f36' : BRANCH_COLORS[treeIndex % BRANCH_COLORS.length];
}

interface Props {
  layout: Layout;
  selectedId?: string | null;
  onSelect?: (n: LaidOutNode) => void;
  colorOverride?: string;
  scale?: number;
  lineHeight?: number;
}

export function TreeSvg({ layout, selectedId, onSelect, colorOverride, scale = 1, lineHeight = 15 }: Props) {
  const pad = 16;
  const w = layout.width + pad * 2;
  const h = layout.height + pad * 2;
  return (
    <svg
      className="tree-svg"
      width={w * scale}
      height={h * scale}
      viewBox={`${-pad} ${-pad} ${w} ${h}`}
      role="img"
      aria-label="idea map"
    >
      {layout.links.map(({ from, to }) => {
        const x1 = from.x + from.width;
        const x2 = to.x;
        const mx = (x1 + x2) / 2;
        return (
          <path
            key={`${from.node.id}-${to.node.id}`}
            d={`M${x1},${from.y} C${mx},${from.y} ${mx},${to.y} ${x2},${to.y}`}
            fill="none"
            stroke={colorOverride ?? colorFor(to.treeIndex)}
            strokeOpacity={0.45}
            strokeWidth={to.depth === 1 ? 2.5 : 1.5}
          />
        );
      })}
      {layout.nodes.map((n) => {
        const color = colorOverride ?? colorFor(n.treeIndex);
        const kind = n.node.kind;
        const filled = kind === 'topic' || kind === 'branch';
        const selected = n.node.id === selectedId;
        return (
          <g
            key={n.node.id}
            transform={`translate(${n.x},${n.y - n.height / 2})`}
            className={`node kind-${kind}${onSelect && kind !== 'topic' ? ' clickable' : ''}`}
            onClick={onSelect && kind !== 'topic' ? () => onSelect(n) : undefined}
          >
            <title>{n.node.text}</title>
            <rect
              width={n.width}
              height={n.height}
              rx={kind === 'topic' ? 10 : 6}
              fill={filled ? color : kind === 'user' ? '#fff8e1' : '#fff'}
              stroke={selected ? '#111' : color}
              strokeWidth={selected ? 3 : kind === 'user' ? 2 : 1.2}
              strokeDasharray={kind === 'user' ? '5 3' : undefined}
            />
            {n.node.fresh && <rect width={n.width} height={n.height} rx={6} fill="none" stroke="#f5b400" strokeWidth={4} strokeOpacity={0.7} className="fresh" />}
            {n.lines.map((line, i) => (
              <text
                key={i}
                x={10}
                y={6 + lineHeight * (i + 0.8)}
                fontSize={kind === 'topic' ? 13.5 : kind === 'branch' ? 12.5 : 12}
                fontWeight={filled ? 600 : 400}
                fill={filled ? '#fff' : '#1d2127'}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
