import type { InteractionProgram } from '../types';

const DX = 210;
const DY = 90;

/** interaction_program: node-link view of the state machine, laid out left to right. */
export function ProgramGraph({ program, active }: { program: InteractionProgram; active?: string }) {
  const layer = new Map<string, number>();
  const init = program.nodes.find((n) => n.initial);
  if (init) layer.set(init.id, 0);
  // longest-path layering (graph is a DAG: traces only go forward)
  for (let it = 0; it < program.nodes.length; it++) {
    let changed = false;
    for (const e of program.edges) {
      const l = (layer.get(e.from) ?? 0) + 1;
      if ((layer.get(e.to) ?? -1) < l) {
        layer.set(e.to, l);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const byLayer = new Map<number, string[]>();
  for (const n of program.nodes) {
    const l = layer.get(n.id) ?? 0;
    byLayer.set(l, [...(byLayer.get(l) ?? []), n.id]);
  }
  const maxRows = Math.max(1, ...[...byLayer.values()].map((v) => v.length));
  const pos = new Map<string, { x: number; y: number }>();
  for (const [l, ids] of byLayer) {
    ids.forEach((id, i) => pos.set(id, { x: 40 + l * DX, y: 50 + (i + (maxRows - ids.length) / 2) * DY }));
  }
  const width = 80 + Math.max(0, ...[...byLayer.keys()]) * DX;
  const height = 60 + maxRows * DY;

  return (
    <div className="graph-wrap">
      <svg className="program-graph" width={width} height={height}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="#8892a6" />
          </marker>
        </defs>
        {program.edges.map((e) => {
          const a = pos.get(e.from)!;
          const b = pos.get(e.to)!;
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          return (
            <g key={e.id} className={`edge ${e.event.actor}`}>
              <path d={`M${a.x + 16},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x - 18},${b.y}`} markerEnd="url(#arrow)" />
              <text x={mx} y={my - 6} textAnchor="middle">
                {e.key}
                {e.support > 1 ? ` ×${e.support}` : ''}
              </text>
              {e.examples[0] && (
                <text x={mx} y={my + 10} textAnchor="middle" className="example">
                  “{e.examples[0].slice(0, 28)}{e.examples[0].length > 28 ? '…' : ''}”
                </text>
              )}
            </g>
          );
        })}
        {program.nodes.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <g key={n.id} className={`node ${n.id === active ? 'active' : ''}`} transform={`translate(${p.x} ${p.y})`}>
              {n.final && <circle r={20} className="final-ring" />}
              <circle r={15} />
              <text textAnchor="middle" dy="0.35em">
                {n.id}
              </text>
              {n.initial && (
                <text y={-24} textAnchor="middle" className="tag">
                  start
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
