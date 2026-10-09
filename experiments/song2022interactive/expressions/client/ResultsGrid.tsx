import { GraphView } from './GraphView';
import { graphLayout } from './layout';
import type { ResultCard } from '../shared/views';

/** Grid of matching graphs — renders results_view_1, filtered_results_view_1 and approximate_results_view_1. Click = [human select]. */
export function ResultsGrid({ cards, selected, onSelect, emptyText }: {
  cards: ResultCard[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  emptyText: string;
}) {
  if (cards.length === 0) return <p className="muted">{emptyText}</p>;
  return (
    <div className="grid">
      {cards.map((c) => (
        <div
          key={c.graph.id}
          className={`card ${selected === c.graph.id ? 'selected' : ''} ${(c.match.round ?? 0) > 0 ? 'approx' : ''}`}
          onClick={() => onSelect?.(c.graph.id)}
        >
          <GraphView nodes={c.graph.nodes} edges={c.graph.edges} positions={graphLayout(c.graph)} size={128} highlight={c.highlight} dimUnhighlighted />
          <div className="card-meta">
            <b>{c.graph.id}</b>
            <span>conf {c.match.confidence.toFixed(2)} · aligned {Math.round(c.coverage * 100)}%</span>
            {(c.match.round ?? 0) > 0 && <span className="badge">new · round {c.match.round}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
