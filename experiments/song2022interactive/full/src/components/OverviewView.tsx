// database_overview_1 (process 1 output) and the [human select] of a source graph (process 2).
import type { DatabaseOverview, Graph } from '../../shared/types';
import { Bars, CategoryLegend, SimilarityScatter } from './Charts';
import { GraphView } from './GraphView';
import { categoryColor } from '../colors';

export function OverviewView({ db, overview, selectedId, onSelect }: {
  db: Graph[];
  overview: DatabaseOverview;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="overview">
      <p className="hint">Structural similarity (projection of match embeddings). Click a graph to use it as an example.</p>
      <SimilarityScatter overview={overview} selectedId={selectedId} onSelect={onSelect} />
      <CategoryLegend categories={overview.categoryCounts.map((c) => c.category)} />
      <div className="chart-row">
        <Bars title="Graphs per category" rows={overview.categoryCounts.map((c) => ({ key: c.category, value: c.count }))} colorOf={categoryColor} />
        <Bars title="Graph size (nodes)" rows={overview.sizeHistogram.filter((b) => b.count).map((b) => ({ key: `${b.bin}–${b.bin + 1}`, value: b.count }))} />
        <Bars title="Node labels" rows={overview.labelCounts.map((l) => ({ key: l.label, value: l.count }))} colorOf={() => '#8a94a6'} />
      </div>
      <div className="thumb-strip">
        {db.map((g) => (
          <button key={g.id} className={'thumb' + (g.id === selectedId ? ' active' : '')} onClick={() => onSelect(g.id)}
            style={{ borderTopColor: categoryColor(g.category) }}>
            <GraphView graph={g} size={64} />
            <span>{g.id}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
