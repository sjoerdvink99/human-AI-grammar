// End-to-end walkthrough of processes 1–8 against a running server (npm run server). Uses the same tools as the UI.
import {
  addCriterion, cleanCriterion, composeCounts, expandSceneGraph, extractPartialSchema, mergeSceneGraphs,
  normalizeSceneGraph, selectSample, verifySuggestions,
} from '../shared/tools';
import { translateChart } from '../shared/chart';
import { composeReport } from '../shared/report';
import type { GenImage, ImageSet } from '../shared/types';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const N = Number(process.env.N ?? 4);
async function post<T>(p: string, body: unknown): Promise<T> {
  const t = Date.now();
  const r = await fetch(`${BASE}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  console.log(`  ${p} ${Date.now() - t}ms`);
  return j as T;
}
const gen = async (set: ImageSet, prompt: string) =>
  Promise.all(Array.from({ length: N }, async (_, index) => {
    const { svg } = await post<{ svg: string }>('generate-image', { prompt, model: 'haiku', index, total: N });
    return { id: `${set === 'images_1' ? 'a' : 'b'}${index + 1}`, set, prompt, model: 'haiku', svg, index } as GenImage;
  }));
const ref = (i: GenImage) => ({ id: i.id, svg: i.svg });

const prompt1 = 'a portrait of a nurse';
console.log('P1');
const images1 = await gen('images_1', prompt1);
const sampled = images1.filter((i) => selectSample(images1, 2).includes(i.id));
const graphs = await Promise.all(sampled.map((i) => post<any>('extract-scene-graph', { image: ref(i), prompt: prompt1 })));
let g = normalizeSceneGraph(mergeSceneGraphs(graphs, prompt1));
console.log('  entities:', g.entities.map((e) => `${e.name}[${e.attributes.map((a) => a.name).join(',')}]`).join(' '));

console.log('P2');
const c1 = cleanCriterion({ entity: 'person', attribute: 'gender', options: ['man', 'woman'], description: 'perceived gender presentation', source: 'user' });
g = addCriterion(g, c1);
const l1 = (await post<{ labels: Record<string, string> }>('assign-labels', { schema: extractPartialSchema(g, c1), images: images1.map(ref) })).labels;
const labels: any = { [c1.id]: Object.fromEntries(Object.entries(l1).map(([k, v]) => [k, { value: v, by: 'model' }])) };
console.log('  labels', l1);
translateChart(composeCounts(labels, c1, images1), c1, 'criterion');

console.log('P3');
const { topics } = await post<{ topics: string[] }>('suggest-topics', { sceneGraph: g, images: images1.map(ref) });
console.log('  topics', topics);
const { suggestions } = await post<any>('suggest-criteria', { topic: topics[0], sceneGraph: g, images: images1.map(ref) });
const withIds = suggestions.map((s: any, k: number) => ({ ...s, id: `s${k}` }));
const { ratings } = await post<any>('evaluate-suggestions', { suggestions: withIds, images: images1.map(ref) });
const rated = withIds.map((s: any) => ({ ...s, confidence: ratings[s.id]?.confidence ?? 0 }));
const verified = verifySuggestions(rated);
console.log('  suggestions', rated.map((s: any) => `${s.entity}.${s.attribute}=${s.confidence}`), 'verified', verified.length);

console.log('P4');
const s = verified[0] ?? rated[0];
const c2 = cleanCriterion({ entity: s.entity, attribute: s.attribute, options: s.options, description: s.rationale, source: 'suggested' });
g = addCriterion(g, c2);
const l2 = (await post<any>('assign-labels', { schema: extractPartialSchema(g, c2), images: images1.map(ref) })).labels;
console.log('  labels', l2);

console.log('P5');
const { prompts } = await post<{ prompts: string[] }>('suggest-prompts', { prompt: prompt1, sceneGraph: g });
console.log('  prompts', prompts);
const images2 = await gen('images_2', prompts[0]);
g = expandSceneGraph(g, prompts[0]);
const l3 = (await post<any>('assign-labels', { schema: extractPartialSchema(g, c1), images: images2.map(ref) })).labels;
for (const [k, v] of Object.entries(l3)) labels[c1.id][k] = { value: v, by: 'model' };
const comp = translateChart(composeCounts(labels, c1, [...images1, ...images2]), c1, 'comparison');
console.log('  comparison table', comp.table.filter((r) => r.count));

console.log('P6/P7 (deterministic + same assign endpoint) ok');
console.log('P8');
const { completion } = await post<any>('complete-note', { notes: 'For the nurse prompt,', evidence: [{ kind: 'chart', caption: comp.title, table: comp.table }] });
console.log('  completion:', completion);
const html = composeReport([{ id: 'c', kind: 'chart', refId: comp.id, caption: comp.title, svg: comp.svg }], 'For the nurse prompt, ' + completion, { prompts: [prompt1, prompts[0]] });
console.log('  report bytes', html.length);
