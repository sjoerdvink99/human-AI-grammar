// result_distribution_1: charts summarising how the matches are distributed over the database.
import type { DatabaseOverview, Graph, Match } from '../../shared/types';
import { Bars, SimilarityScatter } from './Charts';
import { categoryColor } from '../colors';

export function DistributionView({ matches, db, overview, selectedId, onSelect }: {
  matches: Match[];
  db: Graph[];
  overview: DatabaseOverview;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const ids = new Set(matches.map((m) => m.graphId));
  const matched = db.filter((g) => ids.has(g.id));
  const cats = overview.categoryCounts.map((c) => ({
    key: c.category,
    value: c.count,
    highlight: matched.filter((g) => g.category === c.category).length,
  }));
  const sizes = overview.sizeHistogram
    .filter((b) => b.count)
    .map((b) => ({ key: `${b.bin}–${b.bin + 1}`, value: b.count, highlight: matched.filter((g) => Math.floor(g.nodes.length / 2) * 2 === b.bin).length }));
  const confBins = [0.5, 0.6, 0.7, 0.8, 0.9].map((lo) => ({
    key: `${lo.toFixed(1)}–${(lo + 0.1).toFixed(1)}`,
    value: matches.filter((m) => m.confidence >= lo && (lo === 0.9 ? m.confidence <= 1 : m.confidence < lo + 0.1)).length,
  }));
  return (
    <div className="distribution">
      <div>
        <div className="chart-title">Matches in the database</div>
        <SimilarityScatter overview={overview} size={200} highlightIds={ids} selectedId={selectedId} onSelect={(id) => ids.has(id) && onSelect(id)} />
      </div>
      <Bars title="Matches per category" rows={cats} colorOf={categoryColor} width={220} />
      <Bars title="Matches by graph size" rows={sizes} width={220} />
      <Bars title="Model confidence" rows={confBins} width={220} colorOf={() => '#7b3fe4'} />
    </div>
  );
}
