// r12: (artifact visual) — matched graphs (rows) × query nodes (columns); cell = aligned target node,
// opacity = alignment score, red outline = label disagrees with the query node.
import type { Alignment, Graph, QueryGraph } from '../../../shared/types.ts';
import { LABEL_COLORS } from './GraphDraw.tsx';
import { queryColors } from './MatchGallery.tsx';

export function AlignmentMatrix({ r7, r8, r10 }: { r7: QueryGraph; r8: Graph[]; r10: Alignment[] }) {
  const qc = queryColors(r7);
  return (
    <div className="matrix-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th>graph</th>
            {r7.nodes.map((q) => (
              <th key={q.id} style={{ borderBottom: `3px solid ${qc.get(q.id)}` }}>
                {q.id}:{q.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r8.map((g) => {
            const labels = new Map(g.nodes.map((n) => [n.id, n.label]));
            return (
              <tr key={g.id}>
                <td title={g.name}>{g.id}</td>
                {r7.nodes.map((q) => {
                  const a = r10.find((x) => x.graphId === g.id && x.queryNode === q.id);
                  if (!a) return <td key={q.id} className="empty">—</td>;
                  const lab = labels.get(a.targetNode) ?? '?';
                  return (
                    <td
                      key={q.id}
                      title={`${q.id} → ${a.targetNode} (score ${a.score.toFixed(2)})`}
                      style={{
                        background: LABEL_COLORS[lab] ?? '#999',
                        opacity: 0.35 + 0.65 * a.score,
                        outline: lab !== q.label ? '2px solid #d62728' : undefined,
                      }}
                    >
                      {a.targetNode}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
