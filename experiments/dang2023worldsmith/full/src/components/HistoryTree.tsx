// history (artifact graph) as a node-link Tree View; clicking a node = [human select] history_node → [tool extract]
import { useStore } from '../store';
import { svgDataUrl } from '../tools';
import type { HistoryNode, Tile } from '../types';

const KIND: Record<string, string> = {
  text: 'T', sketch: 'S', 'sketch-refine': 'S+', regions: 'R', branch: 'B', asset: 'A', 'asset-blend': 'AB',
};
const NODE_W = 64, NODE_H = 64, GAP_X = 26, GAP_Y = 14;

interface Placed { node: HistoryNode; x: number; y: number }

function layoutTree(nodes: HistoryNode[]): { placed: Placed[]; width: number; height: number } {
  const kids = new Map<string | null, HistoryNode[]>();
  for (const n of nodes) {
    const k = n.parentId && nodes.some((m) => m.id === n.parentId) ? n.parentId : null;
    kids.set(k, [...(kids.get(k) ?? []), n]);
  }
  const placed: Placed[] = [];
  let row = 0;
  let maxDepth = 0;
  const walk = (n: HistoryNode, depth: number) => {
    maxDepth = Math.max(maxDepth, depth);
    const children = kids.get(n.id) ?? [];
    const y0 = row;
    if (!children.length) row++;
    children.forEach((c) => walk(c, depth + 1));
    const y = children.length ? (y0 + row - 1) / 2 : y0;
    placed.push({ node: n, x: depth * (NODE_W + GAP_X) + 8, y: y * (NODE_H + GAP_Y) + 8 });
  };
  (kids.get(null) ?? []).forEach((r) => walk(r, 0));
  return { placed, width: (maxDepth + 1) * (NODE_W + GAP_X) + 16, height: row * (NODE_H + GAP_Y) + 16 };
}

export function HistoryTree({ tile }: { tile: Tile }) {
  const restore = useStore((s) => s.restoreNode);
  const startAssetBranch = useStore((s) => s.startAssetBranch);
  const { placed, width, height } = layoutTree(tile.history);
  const pos = new Map(placed.map((p) => [p.node.id, p]));

  return (
    <div className="tree">
      <div className="panel-head">
        <h3>Generation history</h3>
        <button className="ghost" disabled={tile.history.length > 0 && !tile.selectedNodeId} title="Branch from the selected node, clear the canvas and describe a reusable asset"
          onClick={() => startAssetBranch(tile.id)}>+ Asset branch</button>
      </div>
      {!tile.history.length && <p className="muted">Every generation is recorded here as a node. Click a node to restore its image and inputs; new generations branch from the selected node.</p>}
      <div className="tree-scroll">
        <div style={{ position: 'relative', width, height }}>
          <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }}>
            {placed.map(({ node, x, y }) => {
              const parent = node.parentId ? pos.get(node.parentId) : undefined;
              if (!parent) return null;
              const x1 = parent.x + NODE_W, y1 = parent.y + NODE_H / 2, x2 = x, y2 = y + NODE_H / 2;
              return <path key={node.id} d={`M${x1} ${y1}C${x1 + GAP_X / 2} ${y1} ${x2 - GAP_X / 2} ${y2} ${x2} ${y2}`} stroke="#9aa" fill="none" />;
            })}
          </svg>
          {placed.map(({ node, x, y }) => {
            const img = node.candidates.find((c) => c.id === node.chosenId)?.svg ?? node.candidates.find((c) => c.svg)?.svg;
            const pending = node.candidates.some((c) => c.status === 'pending');
            return (
              <button key={node.id} className={'tree-node' + (node.id === tile.selectedNodeId ? ' sel' : '') + (node.inputs.kind === 'asset' ? ' asset' : '')}
                style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
                title={`${node.inputs.kind}: ${node.inputs.prompt}\n${node.candidates.length} candidate(s)`}
                onClick={() => restore(tile.id, node.id)}>
                {img ? <img src={svgDataUrl(img)} alt="" /> : <span className="muted">{pending ? '…' : '—'}</span>}
                <span className="badge">{KIND[node.inputs.kind]}</span>
                {node.chosenId && <span className="dot" title="a candidate was chosen" />}
              </button>
            );
          })}
        </div>
      </div>
      <p className="legend muted">T text · S sketch · S+ sketch refine · R regions · B branch · A asset · AB asset blend</p>
    </div>
  );
}
