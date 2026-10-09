// beam_tree view; clicking a node is [human select] → beam_path (process 3).
import { BeamNode, END } from '../../shared/types.ts';
import { stateColor } from '../colors.ts';

const DX = 112, DY = 30, W = 96, H = 22;

interface Placed { node: BeamNode; x: number; y: number; parent?: Placed }

function place(root: BeamNode): Placed[] {
  const out: Placed[] = [];
  let leaf = 0;
  const walk = (n: BeamNode, depth: number, parent?: Placed): number => {
    const p: Placed = { node: n, x: 6 + depth * DX, y: 0, parent };
    out.push(p);
    if (!n.children.length) p.y = 6 + leaf++ * DY;
    else {
      const ys = n.children.map((c) => walk(c, depth + 1, p));
      p.y = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    return p.y;
  };
  walk(root, 0);
  return out;
}

export function BeamTree({ root, vocab, selectedId, onSelect }: {
  root: BeamNode;
  vocab: string[];
  selectedId: string | null;
  onSelect: (n: BeamNode) => void;
}) {
  const placed = place(root);
  const width = Math.max(...placed.map((p) => p.x)) + W + 10;
  const height = Math.max(...placed.map((p) => p.y)) + H + 10;
  const selPath = new Set<string>();
  const selected = placed.find((p) => p.node.id === selectedId);
  for (let p = selected; p; p = p.parent) selPath.add(p.node.id);
  return (
    <svg width={width} height={height} className="beamtree">
      {placed.filter((p) => p.parent).map((p) => (
        <path key={p.node.id + 'e'} d={`M${p.parent!.x + W},${p.parent!.y + H / 2} C${p.parent!.x + W + 10},${p.parent!.y + H / 2} ${p.x - 10},${p.y + H / 2} ${p.x},${p.y + H / 2}`}
          stroke={selPath.has(p.node.id) ? '#000' : '#bbb'} strokeWidth={1 + p.node.candidates.length} fill="none" />
      ))}
      {placed.map((p) => {
        const selectable = p.node.state !== END;
        return (
          <g key={p.node.id} transform={`translate(${p.x},${p.y})`} className={selectable ? 'node' : ''} onClick={() => selectable && onSelect(p.node)}>
            <rect width={W} height={H} rx={4} fill={stateColor(p.node.state, vocab)} stroke={selectedId === p.node.id ? '#000' : 'none'} strokeWidth={3} opacity={selPath.size && !selPath.has(p.node.id) ? 0.55 : 1} />
            <text x={W / 2} y={H / 2 + 4} textAnchor="middle">{p.node.state} ({p.node.candidates.length})</text>
            <title>{p.node.path.join(' → ') || 'START'} — {p.node.candidates.length} candidate(s)</title>
          </g>
        );
      })}
    </svg>
  );
}
