// results_view / filtered_results_view / approximate_results_view, and the
// [human select] of a match (process 4).
import type { ApproxMatch, Correspondence, Graph, Match } from '../../shared/types';
import { GraphView } from './GraphView';
import { categoryColor } from '../colors';

export function correspondenceHighlight(corr: Correspondence[], graphId: string, queryColors: Record<string, string>) {
  const h: Record<string, string> = {};
  for (const c of corr) if (c.graphId === graphId) h[c.targetNode] = queryColors[c.queryNode] ?? '#333';
  return h;
}

export function ResultsView({ matches, db, correspondences, queryColors, selectedId, onSelect, emptyText }: {
  matches: (Match | ApproxMatch)[];
  db: Graph[];
  correspondences: Correspondence[];
  queryColors: Record<string, string>;
  selectedId: string | null;
  onSelect: (graphId: string) => void;
  emptyText: string;
}) {
  const byId = new Map(db.map((g) => [g.id, g]));
  if (!matches.length) return <p className="empty">{emptyText}</p>;
  return (
    <div className="results-grid">
      {matches.map((m) => {
        const g = byId.get(m.graphId)!;
        const step = (m as ApproxMatch).step;
        return (
          <button key={m.graphId} className={'result-card' + (m.graphId === selectedId ? ' active' : '')} onClick={() => onSelect(m.graphId)}
            title={m.rationale}>
            <GraphView graph={g} size={120} highlight={correspondenceHighlight(correspondences, g.id, queryColors)} fadeUnhighlighted />
            <div className="card-meta">
              <b>{g.id}</b>
              <span className="tag" style={{ background: categoryColor(g.category) }}>{g.category}</span>
              {step != null && <span className="tag step">−{step} node{step > 1 ? 's' : ''}</span>}
            </div>
            <div className="conf"><div style={{ width: `${m.confidence * 100}%` }} /></div>
          </button>
        );
      })}
    </div>
  );
}
