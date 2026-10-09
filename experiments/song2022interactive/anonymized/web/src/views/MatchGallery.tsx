// r11 / r17 / r25: (artifact visual) — gallery of graphs, aligned nodes ringed in the query node's colour.
// Clicking a card in r11 = P4 [human select] → r13.
import type { Alignment, Graph, QueryGraph } from '../../../shared/types.ts';
import { GraphDraw, MATCH_COLORS } from './GraphDraw.tsx';

export function queryColors(q: QueryGraph): Map<string, string> {
  return new Map(q.nodes.map((n, i) => [n.id, MATCH_COLORS[i % MATCH_COLORS.length]]));
}

export function MatchGallery({
  graphs,
  query,
  alignment,
  selectedId,
  onSelect,
  badge,
}: {
  graphs: Graph[];
  query?: QueryGraph;
  alignment?: Alignment[];
  selectedId?: string;
  onSelect?: (g: Graph) => void;
  badge?: (g: Graph) => string | undefined;
}) {
  if (!graphs.length) return <p className="muted">No graphs.</p>;
  const qc = query ? queryColors(query) : new Map<string, string>();
  return (
    <div className="gallery">
      {graphs.map((g) => {
        const hl = new Map<string, string>();
        let score = 0;
        let n = 0;
        for (const a of alignment ?? [])
          if (a.graphId === g.id) {
            hl.set(a.targetNode, qc.get(a.queryNode) ?? '#111');
            score += a.score;
            n++;
          }
        return (
          <div
            key={g.id}
            className={`card ${g.id === selectedId ? 'selected' : ''} ${onSelect ? 'clickable' : ''}`}
            onClick={() => onSelect?.(g)}
          >
            <GraphDraw graph={g} width={130} height={110} highlight={hl} dimUnhighlighted={hl.size > 0} />
            <div className="card-caption">
              <b>{g.id}</b> {g.name}
              {alignment && (
                <div className="muted">{n ? `aligned ${n}/${query?.nodes.length} · ${(score / n).toFixed(2)}` : 'no alignment'}</div>
              )}
              {badge?.(g) && <div className="badge">{badge(g)}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
