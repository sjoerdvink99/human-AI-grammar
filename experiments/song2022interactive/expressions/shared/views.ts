import type { Correspondence, Graph, Match, QueryGraph } from './types';

export const QUERY_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324', '#469990', '#800000', '#808000', '#000075'];

export function queryColor(query: QueryGraph, queryNode: number): string {
  const i = query.nodes.findIndex((n) => n.id === queryNode);
  return i < 0 ? '#999' : QUERY_COLORS[i % QUERY_COLORS.length];
}

export interface ResultCard {
  graph: Graph;
  match: Match;
  /** target node id -> colour of the query node it corresponds to */
  highlight: Record<number, string>;
  coverage: number; // fraction of query nodes with a correspondence
}

/** [tool translate]: matches + correspondences -> (results_view_1 | filtered_results_view_1 | approximate_results_view_1) */
export function buildResultsView(query: QueryGraph, matches: Match[], db: Map<string, Graph>, corr: Correspondence[]): ResultCard[] {
  return matches.flatMap((m) => {
    const graph = db.get(m.graphId);
    if (!graph) return [];
    const mine = corr.filter((c) => c.graphId === m.graphId);
    const highlight: Record<number, string> = {};
    for (const c of mine) highlight[c.targetNode] = queryColor(query, c.queryNode);
    return [{ graph, match: m, highlight, coverage: query.nodes.length ? mine.length / query.nodes.length : 0 }];
  });
}

export interface Distribution { title: string; bars: { key: string; count: number }[] }

/** [tool translate]: matches -> (result_distribution_1: artifact visual) */
export function buildResultDistribution(matches: Match[], db: Map<string, Graph>): Distribution[] {
  const scene = new Map<string, number>();
  const size = new Map<string, number>();
  const conf = new Map<string, number>();
  for (const m of matches) {
    const g = db.get(m.graphId);
    if (!g) continue;
    scene.set(g.scene, (scene.get(g.scene) ?? 0) + 1);
    const b = `${Math.floor(g.nodes.length / 4) * 4}–${Math.floor(g.nodes.length / 4) * 4 + 3}`;
    size.set(b, (size.get(b) ?? 0) + 1);
    const c = `${(Math.min(0.9, Math.floor(m.confidence * 5) / 5)).toFixed(1)}+`;
    conf.set(c, (conf.get(c) ?? 0) + 1);
  }
  const sortBars = (mp: Map<string, number>, numeric: boolean) =>
    [...mp].map(([key, count]) => ({ key, count })).sort((a, b) => (numeric ? parseFloat(a.key) - parseFloat(b.key) : b.count - a.count));
  return [
    { title: 'Scene', bars: sortBars(scene, false) },
    { title: 'Graph size (nodes)', bars: sortBars(size, true) },
    { title: 'Model confidence', bars: sortBars(conf, true) },
  ];
}

export interface ComparisonView {
  query: QueryGraph;
  target: Graph;
  rows: { queryNode: number; queryLabel: string; targetNode: number | null; targetLabel: string; score: number; color: string }[];
  targetHighlight: Record<number, string>;
}

/** [tool translate]: query + selected_match + node_correspondences -> (comparison_view_1: artifact visual) */
export function buildComparisonView(query: QueryGraph, target: Graph, corr: Correspondence[]): ComparisonView {
  const mine = corr.filter((c) => c.graphId === target.id);
  const targetHighlight: Record<number, string> = {};
  const rows = query.nodes.map((qn) => {
    const c = mine.find((x) => x.queryNode === qn.id);
    const color = queryColor(query, qn.id);
    if (c) targetHighlight[c.targetNode] = color;
    const tn = c ? target.nodes.find((n) => n.id === c.targetNode) : undefined;
    return { queryNode: qn.id, queryLabel: qn.label, targetNode: tn?.id ?? null, targetLabel: tn?.label ?? '—', score: c?.score ?? 0, color };
  });
  return { query, target, rows, targetHighlight };
}
