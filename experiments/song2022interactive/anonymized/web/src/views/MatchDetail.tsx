// r14: (artifact visual) — P4 [tool translate] r7 + r13 + r10: query and selected match side by side.
import type { Alignment, Graph, QueryGraph } from '../../../shared/types.ts';
import { GraphDraw } from './GraphDraw.tsx';
import { queryColors } from './MatchGallery.tsx';

export function MatchDetail({ r7, r13, r10 }: { r7: QueryGraph; r13: Graph; r10: Alignment[] }) {
  const qc = queryColors(r7);
  const rows = r10.filter((a) => a.graphId === r13.id);
  const hl = new Map(rows.map((a) => [a.targetNode, qc.get(a.queryNode)!]));
  const labels = new Map(r13.nodes.map((n) => [n.id, n.label]));
  return (
    <div className="detail">
      <div className="detail-pair">
        <figure>
          <GraphDraw graph={r7} width={160} height={160} highlight={qc} showIds />
          <figcaption>query pattern</figcaption>
        </figure>
        <figure>
          <GraphDraw graph={r13} width={240} height={240} highlight={hl} showIds />
          <figcaption>
            {r13.id} · {r13.name}
          </figcaption>
        </figure>
      </div>
      <table className="plain">
        <thead>
          <tr>
            <th>query node</th>
            <th>→ target</th>
            <th>score</th>
          </tr>
        </thead>
        <tbody>
          {r7.nodes.map((q) => {
            const a = rows.find((x) => x.queryNode === q.id);
            return (
              <tr key={q.id}>
                <td>
                  <i className="swatch" style={{ background: qc.get(q.id) }} /> {q.id}:{q.label}
                </td>
                <td className={a && labels.get(a.targetNode) !== q.label ? 'bad' : ''}>
                  {a ? `${a.targetNode}:${labels.get(a.targetNode)}` : 'unassigned'}
                </td>
                <td>
                  {a && (
                    <span className="bar">
                      <span style={{ width: `${a.score * 100}%` }} />
                    </span>
                  )}{' '}
                  {a?.score.toFixed(2)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
