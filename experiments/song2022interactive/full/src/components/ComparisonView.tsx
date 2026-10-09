// comparison_view_1: query and selected match side by side with corresponding nodes highlighted.
import type { Correspondence, Graph, Match } from '../../shared/types';
import { GraphView } from './GraphView';
import { correspondenceHighlight } from './ResultsView';
import type { Positions } from '../layout';

export function ComparisonView({ query, queryPositions, match, info, correspondences, queryColors, removedNodes, onClose }: {
  query: Graph;
  queryPositions?: Positions;
  match: Graph;
  info?: Match;
  correspondences: Correspondence[];
  queryColors: Record<string, string>;
  removedNodes?: Graph['nodes'];
  onClose: () => void;
}) {
  const rows = correspondences.filter((c) => c.graphId === match.id);
  const qHighlight: Record<string, string> = {};
  for (const n of query.nodes) qHighlight[n.id] = queryColors[n.id];
  const label = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)?.label ?? '?';
  return (
    <div className="comparison">
      <div className="comparison-head">
        <h3>Compare query ↔ {match.id} <small>({match.category})</small></h3>
        <button onClick={onClose}>Close</button>
      </div>
      <div className="side-by-side">
        <figure>
          <GraphView graph={query} size={240} highlight={qHighlight} positions={queryPositions} showIds />
          <figcaption>Query pattern{removedNodes?.length ? ` (removed: ${removedNodes.map((n) => `${n.id}:${n.label}`).join(', ')})` : ''}</figcaption>
        </figure>
        <figure>
          <GraphView graph={match} size={240} highlight={correspondenceHighlight(correspondences, match.id, queryColors)} showIds />
          <figcaption>{match.id}{info ? ` · confidence ${info.confidence.toFixed(2)}` : ''}</figcaption>
        </figure>
      </div>
      {info && <p className="rationale">model_1: {info.rationale}</p>}
      <table className="corr">
        <thead><tr><th>Query node</th><th>Matched node</th><th>Labels</th><th>Score</th></tr></thead>
        <tbody>
          {query.nodes.map((n) => {
            const r = rows.find((x) => x.queryNode === n.id);
            const ok = r && label(match, r.targetNode) === n.label;
            return (
              <tr key={n.id}>
                <td><i className="swatch" style={{ background: queryColors[n.id] }} />{n.id} ({n.label})</td>
                <td>{r ? r.targetNode : '—'}</td>
                <td className={r ? (ok ? 'ok' : 'warn') : ''}>{r ? `${n.label} → ${label(match, r.targetNode)}` : 'unmatched'}</td>
                <td>{r ? r.score.toFixed(2) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
