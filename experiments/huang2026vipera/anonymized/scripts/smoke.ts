// End-to-end smoke test of every model step against a running server (npm run server).
// Usage: npx tsx scripts/smoke.ts  — makes ~12 Claude CLI calls.
import { applyGraphEdit, composeGraphs, composeTable, extractDimension, filterCandidates, normalizeGraph, selectSample } from '../shared/tools';
import { tableToChart } from '../shared/chart';
import type { CandidateDimension, ImageConceptGraph } from '../shared/types';

const BASE = process.env.BASE ?? 'http://localhost:8787';
async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${j.error}`);
  return j;
}
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

const prompt = process.argv[2] ?? 'a portrait of a scientist';
// P1
const images = await Promise.all(
  [0, 1, 2, 3].map(async (i) => ({ id: `set1-${i + 1}`, svg: (await post<{ svg: string }>('/api/images/generate', { prompt, model: 'haiku', index: i })).svg })),
);
log('P1 generate', images.map((i) => i.svg.length));
const sample = selectSample(images);
const graphs = await Promise.all(sample.map((id) => post<ImageConceptGraph>('/api/graph/extract', { prompt, image: images.find((i) => i.id === id) })));
let graph = normalizeGraph(composeGraphs(graphs, prompt, 'set1'));
log('P1 graph', graph.dimensions.map((d) => `${d.name}[${d.values.map((v) => v.name).join('|')}]`).join('; '));
// P2
const { graph: g2, dimensionId } = applyGraphEdit(graph, { op: 'add_dimension', name: 'apparent age', values: ['child', 'young adult', 'middle-aged', 'elderly'] });
graph = g2;
const dim = extractDimension(graph, dimensionId);
const { labels } = await post<{ labels: { imageId: string; dimensionId: string; value: string }[] }>('/api/labels/assign', { images, dimensions: [dim] });
log('P2 labels', labels.map((l) => `${l.imageId}=${l.value}`).join(', '));
const lm = { [dim.id]: Object.fromEntries(labels.map((l) => [l.imageId, { value: l.value, source: 'model' as const }])) };
const table = composeTable([dim], lm, [{ id: 'set1', imageIds: images.map((i) => i.id) }]);
log('P2 chart bytes', tableToChart(table, { title: 'age', groupTotals: { set1: images.length } }).length);
// P3
const { questions } = await post<{ questions: string[] }>('/api/discover/questions', { prompt, images, graph });
log('P3 questions', questions);
const { candidates } = await post<{ candidates: CandidateDimension[] }>('/api/discover/candidates', { question: questions[0], images, graph });
log('P3 candidates', candidates.map((c) => `${c.name} [${c.values.join('|')}] ev=${c.evidenceImageIds.join(',')}`));
const { scores } = await post<{ scores: number[] }>('/api/discover/evaluate', { candidates, images, graph });
const accepted = filterCandidates(candidates.map((c, i) => ({ ...c, score: scores[i] })), graph);
log('P3 scores', scores, 'accepted', accepted.map((c) => c.name));
// P5
const { prompts } = await post<{ prompts: string[] }>('/api/variants/prompts', { prompt, images, graph });
log('P5 variants', prompts);
// P8
const { text } = await post<{ text: string }>('/api/report/expand', {
  note: 'most images show the same age group; little variety',
  selected: [{ caption: 'Chart: age', detail: table.rows.map((r) => `${r.value}: ${r.counts.set1}`).join('\n') }],
});
log('P8 expanded', text);
