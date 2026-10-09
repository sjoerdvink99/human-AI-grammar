import type { BeamNode } from '../../shared/tools.ts';
import { stateColor } from './StateText.tsx';

/**
 * beam_tree (graph) as a horizontal tree: the generated path runs left to right,
 * alternatives hang below each position. Clicking an alternative is [human select] → beam_path.
 */
export function BeamTree({ root, selectedId, onPick }: { root: BeamNode; selectedId?: string; onPick: (n: BeamNode) => void }) {
  const cols: BeamNode[][] = [];
  let cur: BeamNode | undefined = root;
  while (cur && cur.children.length) {
    cols.push(cur.children);
    cur = cur.children.find((c) => c.chosen);
  }
  const colW = 110;
  const rowH = 30;
  const maxRows = Math.max(1, ...cols.map((c) => c.length));
  const width = cols.length * colW + 20;
  const height = maxRows * rowH + 20;
  return (
    <div className="beam-wrap">
      <svg width={width} height={height}>
        {cols.map((col, i) =>
          col.map((n, j) => {
            const x = 10 + i * colW;
            const y = 10 + (n.chosen ? 0 : j * rowH);
            const px = x - colW + 100;
            return (
              <g key={n.id}>
                {i > 0 && <path d={`M${px},${10 + 11} C${px + 5},${10 + 11} ${x - 5},${y + 11} ${x},${y + 11}`} className={n.chosen ? 'bt-edge chosen' : 'bt-edge'} />}
                <g
                  className={`bt-node ${n.chosen ? 'chosen' : 'alt'} ${n.id === selectedId ? 'picked' : ''} ${n.inGraph ? '' : 'outside'}`}
                  onClick={() => !n.chosen && onPick(n)}
                >
                  <title>
                    {n.chosen ? `generated: "${n.text}"` : `alternative: state ${n.state}, "${n.token}…"`}
                    {n.inGraph ? '' : ' (outside current constraint graph)'}
                  </title>
                  <rect className="bt-box" x={x} y={y} width={100} height={22} rx={4} style={{ stroke: stateColor(n.state) }} />
                  <rect x={x} y={y} width={18} height={22} rx={4} style={{ fill: stateColor(n.state) }} />
                  <text x={x + 9} y={y + 15} textAnchor="middle" className="bt-state">
                    {n.state}
                  </text>
                  <text x={x + 22} y={y + 15} className="bt-token">
                    {(n.chosen ? n.text : n.token + '…').slice(0, 11)}
                  </text>
                </g>
              </g>
            );
          }),
        )}
      </svg>
    </div>
  );
}
