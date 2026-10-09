import { GraphView } from './GraphView';
import { graphLayout } from './layout';
import type { ComparisonView as CV } from '../shared/views';
import type { Graph } from '../shared/types';

/** (comparison_view_1: artifact visual) — query and selected match side by side with colour-linked correspondences. */
export function ComparisonView({ view, source, onClose }: { view: CV; source: Graph; onClose: () => void }) {
  const qHighlight = Object.fromEntries(view.rows.map((r) => [r.queryNode, r.color]));
  return (
    <div className="comparison">
      <div className="row-between">
        <h3>Comparison: query ↔ {view.target.id}</h3>
        <button onClick={onClose}>Close</button>
      </div>
      <div className="side-by-side">
        <figure>
          <GraphView nodes={view.query.nodes} edges={view.query.edges} positions={graphLayout(source)} size={260} highlight={qHighlight} showLabels />
          <figcaption>Query (from {view.query.sourceGraphId})</figcaption>
        </figure>
        <figure>
          <GraphView nodes={view.target.nodes} edges={view.target.edges} positions={graphLayout(view.target)} size={260} highlight={view.targetHighlight} showLabels dimUnhighlighted />
          <figcaption>{view.target.id} ({view.target.scene})</figcaption>
        </figure>
      </div>
      <table className="corr">
        <thead><tr><th></th><th>query node</th><th>→ match node</th><th>alignment score</th></tr></thead>
        <tbody>
          {view.rows.map((r) => (
            <tr key={r.queryNode}>
              <td><i className="swatch" style={{ background: r.color }} /></td>
              <td>{r.queryLabel} #{r.queryNode}</td>
              <td>{r.targetNode == null ? <span className="muted">unaligned</span> : `${r.targetLabel} #${r.targetNode}`}</td>
              <td>{r.targetNode == null ? '—' : r.score.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
