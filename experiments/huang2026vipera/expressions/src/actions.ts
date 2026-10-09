// Process orchestration: each exported function implements one process (or one human-triggered segment of one)
// from design.json, calling tools (shared/) and model operations (api → server/operations.ts) in design order.
import { api } from './api';
import { setProject, setUi, store } from './store';
import {
  addCriterion, cleanCriterion, composeCounts, expandSceneGraph, extractPartialSchema, mergeSceneGraphs,
  normalizeSceneGraph, selectSample, updateCriterionInGraph,
} from '../shared/tools';
import { translateChart } from '../shared/chart';
import { composeReport } from '../shared/report';
import {
  emptyProject, type ChartKind, type Criterion, type CriterionSuggestion, type Evidence, type GenImage,
  type ImageSet, type ModelChoice, type SceneGraph,
} from '../shared/types';

const P = () => store.get().project;

async function withBusy<T>(key: string, msg: string, fn: () => Promise<T>): Promise<T | undefined> {
  setUi((u) => ({ ...u, busy: { ...u.busy, [key]: msg }, errors: { ...u.errors, [key]: undefined } }));
  try {
    return await fn();
  } catch (e: any) {
    setUi((u) => ({ ...u, errors: { ...u.errors, [key]: e?.message ?? String(e) } }));
    return undefined;
  } finally {
    setUi((u) => ({ ...u, busy: { ...u.busy, [key]: undefined } }));
  }
}
const status = (key: string, msg: string) => setUi((u) => ({ ...u, busy: { ...u.busy, [key]: msg } }));

const ref = (i: GenImage) => ({ id: i.id, svg: i.svg });
function pushGraph(g: SceneGraph) {
  setProject((p) => ({ ...p, sceneGraph: g, sceneGraphHistory: [...p.sceneGraphHistory, g] }));
}
function evenSample<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, k) => xs[Math.floor((k * xs.length) / n)]);
}

/** [model_1 generate]~ for a whole set, images appear as they finish. Failed samples are retried once. */
async function generateSet(set: ImageSet, prompt: string, count: number, model: ModelChoice): Promise<GenImage[]> {
  setProject((p) => ({ ...p, images: p.images.filter((i) => i.set !== set) }));
  setUi((u) => ({ ...u, pendingImages: { ...u.pendingImages, [set]: count } }));
  const made: GenImage[] = [];
  await Promise.all(
    Array.from({ length: count }, async (_, index) => {
      try {
        let svg: string;
        try { svg = (await api.generateImage({ prompt, model, index, total: count })).svg; }
        catch { svg = (await api.generateImage({ prompt, model, index, total: count })).svg; }
        const img: GenImage = { id: `${set === 'images_1' ? 'a' : 'b'}${index + 1}`, set, prompt, model, svg, index };
        made.push(img);
        setProject((p) => ({ ...p, images: [...p.images, img].sort((x, y) => x.set.localeCompare(y.set) || x.index - y.index) }));
      } finally {
        setUi((u) => ({ ...u, pendingImages: { ...u.pendingImages, [set]: (u.pendingImages[set] ?? 1) - 1 } }));
      }
    }),
  );
  if (!made.length) throw new Error('No images could be generated.');
  return made.sort((a, b) => a.index - b.index);
}

// ===================== Process 1 =====================
export function runProcess1(prompt: string, imageCount: number, modelChoice: ModelChoice) {
  return withBusy('p1', 'Generating images…', async () => {
    if (!prompt.trim()) throw new Error('Enter a prompt.');
    // A new audit starts from a new prompt_1.
    store.set((s) => ({ ...s, project: { ...emptyProject(), prompts: [prompt.trim()], imageCount, modelChoice } }));
    const images = await generateSet('images_1', prompt.trim(), imageCount, modelChoice); // [model_1 generate]~
    const sampledImageIds = selectSample(images); // [tool_1 select]
    setProject((p) => ({ ...p, sampledImageIds }));
    status('p1', `Extracting scene graphs from ${sampledImageIds.length} sampled images…`);
    const sampled = images.filter((i) => sampledImageIds.includes(i.id));
    const settled = await Promise.allSettled(sampled.map((i) => api.extractSceneGraph({ image: ref(i), prompt }))); // [model_2 extract]~
    const graphs = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (!graphs.length) throw new Error('Scene graph extraction failed for all sampled images.');
    setProject((p) => ({ ...p, imageSceneGraphs: graphs }));
    const merged = mergeSceneGraphs(graphs, prompt.trim()); // [tool_1 compose]
    pushGraph(merged);
    pushGraph(normalizeSceneGraph(merged)); // [tool_1 modify] → scene_graph_1
  });
}

/** Shared tail of processes 2, 4, 5, 6: [tool_1 extract] → [model_3 assign] → [tool_1 compose] → [tool_2 translate]. */
async function labelAndChart(criterion: Criterion, imageIds: string[], kind: ChartKind, key: string) {
  const g = P().sceneGraph!;
  const schema = extractPartialSchema(g, criterion); // [tool_1 extract] → partial_schema
  const imgs = P().images.filter((i) => imageIds.includes(i.id));
  status(key, `Labelling ${imgs.length} images on “${criterion.attribute}”…`);
  const { labels } = await api.assignLabels({ schema, images: imgs.map(ref) }); // [model_3 assign]
  setProject((p) => {
    const byCrit = { ...(p.labels[criterion.id] ?? {}) };
    for (const [id, value] of Object.entries(labels)) byCrit[id] = { value, by: 'model' };
    return { ...p, labels: { ...p.labels, [criterion.id]: byCrit } };
  });
  buildChart(criterion, kind);
}

/** [tool_1 compose] + [tool_2 translate] for one criterion. */
function buildChart(criterion: Criterion, kind: ChartKind) {
  const p = P();
  const sets: ImageSet[] = kind === 'comparison' ? ['images_1', 'images_2'] : ['images_1'];
  const scoped = kind === 'relabeled' ? (['images_1', 'images_2'] as ImageSet[]).filter((s) => p.images.some((i) => i.set === s)) : sets;
  const table = composeCounts(p.labels, criterion, p.images, scoped);
  const prompts = Object.fromEntries((p.sceneGraph?.prompts ?? []).map((x) => [x.set, x.text]));
  const chart = translateChart(table, criterion, kind, prompts);
  setProject((q) => ({ ...q, charts: [...q.charts.filter((c) => c.id !== chart.id), chart] }));
}

/** Recompute every existing chart of a criterion after its labels change (process 7). */
function refreshCharts(criterionId: string) {
  const c = P().criteria.find((x) => x.id === criterionId);
  if (!c) return;
  for (const ch of P().charts.filter((x) => x.criterionId === criterionId)) buildChart(c, ch.kind);
}

// ===================== Process 2 =====================
export function runProcess2(input: { entity: string; attribute: string; options: string[]; description: string }) {
  return withBusy('p2', 'Adding criterion…', async () => {
    const criterion = cleanCriterion({ ...input, source: 'user' }); // [human specify] → criterion_1 (validated)
    if (P().criteria.some((c) => c.entity === criterion.entity && c.attribute === criterion.attribute))
      throw new Error('That criterion already exists; edit it in the scene graph instead.');
    setProject((p) => ({ ...p, criteria: [...p.criteria, criterion] }));
    pushGraph(addCriterion(P().sceneGraph!, criterion)); // [tool_1 modify] → scene_graph_2
    const ids = P().images.filter((i) => i.set === 'images_1').map((i) => i.id);
    await labelAndChart(criterion, ids, 'criterion', 'p2');
  });
}

// ===================== Process 3 =====================
const contextImages = () => evenSample(P().images.filter((i) => i.set === 'images_1'), 8).map(ref);

export function runSuggestTopics() {
  return withBusy('p3', 'Suggesting auditing topics…', async () => {
    const { topics } = await api.suggestTopics({ sceneGraph: P().sceneGraph, images: contextImages() }); // [model_4 generate]~
    setProject((p) => ({ ...p, suggestedTopics: topics }));
  });
}

export function runChooseTopic(topic: string) {
  return withBusy('p3', 'Suggesting criteria…', async () => {
    setProject((p) => ({ ...p, guidanceTopic: topic, criterionSuggestions: [] })); // [human select] → guidance_topic
    const images = contextImages();
    const { suggestions } = await api.suggestCriteria({ topic, sceneGraph: P().sceneGraph, images }); // [model_4 generate]~
    const withIds: CriterionSuggestion[] = suggestions.map((s, k) => ({ ...s, id: `s${Date.now().toString(36)}${k}` }));
    status('p3', 'Verifying suggestions…');
    const used = new Set(withIds.flatMap((s) => s.comparisonImageIds));
    const evalImages = images.filter((i) => used.has(i.id)).length ? images.filter((i) => used.has(i.id)) : images;
    const { ratings } = await api.evaluateSuggestions({ suggestions: withIds, images: evalImages }); // [model_4 evaluate]
    const rated = withIds.map((s) => ({ ...s, confidence: ratings[s.id]?.confidence ?? 0, confidenceReason: ratings[s.id]?.reason ?? '' }));
    setProject((p) => ({ ...p, criterionSuggestions: rated })); // [tool_1 select] applied in the view via verifySuggestions
  });
}

// ===================== Process 4 =====================
export function runProcess4(s: CriterionSuggestion) {
  return withBusy('p4', 'Adding suggested criterion…', async () => {
    const criterion = cleanCriterion({ entity: s.entity, attribute: s.attribute, options: s.options, description: s.rationale, source: 'suggested' }); // [human select] → criterion_2
    if (P().criteria.some((c) => c.entity === criterion.entity && c.attribute === criterion.attribute))
      throw new Error('That criterion already exists.');
    setProject((p) => ({ ...p, criteria: [...p.criteria, criterion] }));
    pushGraph(addCriterion(P().sceneGraph!, criterion)); // [tool_1 modify] → scene_graph_3
    const ids = P().images.filter((i) => i.set === 'images_1').map((i) => i.id);
    await labelAndChart(criterion, ids, 'suggested_criterion', 'p4');
  });
}

// ===================== Process 5 =====================
export function runSuggestPrompts() {
  return withBusy('p5', 'Suggesting prompts…', async () => {
    const { prompts } = await api.suggestPrompts({ prompt: P().prompts[0], sceneGraph: P().sceneGraph }); // [model_4 generate]~
    setProject((p) => ({ ...p, promptSuggestions: prompts }));
  });
}

export function runComparePrompt(prompt2: string) {
  return withBusy('p5', 'Generating comparison images…', async () => {
    if (!prompt2.trim()) throw new Error('Choose or write a prompt.');
    const p0 = P();
    setProject((p) => ({ ...p, prompts: [p.prompts[0], prompt2.trim()] })); // [human select] → prompt_2
    const imgs2 = await generateSet('images_2', prompt2.trim(), p0.imageCount, p0.modelChoice); // [model_1 generate]~ → images_2
    pushGraph(expandSceneGraph(P().sceneGraph!, prompt2.trim())); // [tool_1 expand] → scene_graph_4
    for (const c of P().criteria) {
      await labelAndChart(c, imgs2.map((i) => i.id), 'comparison', 'p5'); // [model_3 assign] → comparison_labels, compose, translate
    }
  });
}

/** Re-run the process 5 labelling tail for criteria added after images_2 was generated. */
export function runUpdateComparison() {
  return withBusy('p5', 'Labelling comparison images…', async () => {
    const ids = P().images.filter((i) => i.set === 'images_2').map((i) => i.id);
    if (!ids.length) throw new Error('Generate comparison images first.');
    for (const c of P().criteria.filter((c) => !P().charts.some((ch) => ch.id === `comparison_${c.id}`))) {
      await labelAndChart(c, ids, 'comparison', 'p5');
    }
  });
}

// ===================== Process 6 =====================
/** [human modify] → scene_graph_5: edit a criterion's options in the scene graph. */
export function editCriterion(id: string, options: string[], description: string) {
  return withBusy('p6', 'Updating criterion…', async () => {
    const old = P().criteria.find((c) => c.id === id)!;
    const c = cleanCriterion({ ...old, options, description });
    setProject((p) => ({ ...p, criteria: p.criteria.map((x) => (x.id === id ? c : x)) }));
    pushGraph(updateCriterionInGraph(P().sceneGraph!, c));
    refreshCharts(id);
    // Images whose label is no longer an option are preselected for relabelling.
    const stale = Object.entries(P().labels[id] ?? {}).filter(([, l]) => !c.options.includes(l.value)).map(([k]) => k);
    setUi((u) => ({ ...u, relabelMode: id, relabelImageIds: stale }));
  });
}

export function startRelabel(criterionId: string | null) {
  setUi((u) => ({ ...u, relabelMode: criterionId, relabelImageIds: [] }));
}
export function toggleRelabelImage(imageId: string) {
  setUi((u) => ({ ...u, relabelImageIds: u.relabelImageIds.includes(imageId) ? u.relabelImageIds.filter((x) => x !== imageId) : [...u.relabelImageIds, imageId] }));
}
/** [human select] relabel_images → [tool_1 extract] → [model_3 assign] → compose → translate (relabeled_chart). */
export function runRelabel() {
  return withBusy('p6', 'Relabelling…', async () => {
    const { relabelMode, relabelImageIds } = store.get().ui;
    const c = P().criteria.find((x) => x.id === relabelMode);
    if (!c || !relabelImageIds.length) throw new Error('Select images to relabel.');
    await labelAndChart(c, relabelImageIds, 'relabeled', 'p6');
    refreshCharts(c.id);
    setUi((u) => ({ ...u, relabelMode: null, relabelImageIds: [] }));
  });
}

// ===================== Process 7 =====================
/** [human modify]: criterion_labels_1 → criterion_labels_2 */
export function setLabel(criterionId: string, imageId: string, value: string) {
  setProject((p) => ({ ...p, labels: { ...p.labels, [criterionId]: { ...(p.labels[criterionId] ?? {}), [imageId]: { value, by: 'human' } } } }));
  refreshCharts(criterionId);
}

// ===================== Process 8 =====================
/** [human select] → bookmarked_evidence */
export function toggleEvidence(e: Omit<Evidence, 'id'>) {
  setProject((p) => {
    const exists = p.evidence.find((x) => x.kind === e.kind && x.refId === e.refId);
    return { ...p, evidence: exists ? p.evidence.filter((x) => x !== exists) : [...p.evidence, { ...e, id: `${e.kind}:${e.refId}` }] };
  });
}
/** [human specify] → notes */
export const setNotes = (notes: string) => setProject((p) => ({ ...p, notes }));

/** [model_5 expand]~ → note_completion */
export function runCompleteNote() {
  return withBusy('p8', 'Writing…', async () => {
    const p = P();
    const evidence = p.evidence.map((e) => ({
      kind: e.kind,
      caption: e.caption,
      table: e.kind === 'chart' ? p.charts.find((c) => c.id === e.refId)?.table : undefined,
    }));
    const { completion } = await api.completeNote({ notes: p.notes, evidence });
    setUi((u) => ({ ...u, noteCompletion: completion }));
  });
}
/** [human select] accept or dismiss the completion → notes_2 */
export function acceptCompletion(accept: boolean) {
  const c = store.get().ui.noteCompletion;
  if (accept && c) setNotes((P().notes.trimEnd() + (P().notes.trim() ? ' ' : '') + c).trimStart());
  setUi((u) => ({ ...u, noteCompletion: '' }));
}
/** [tool_1 compose] → audit_report */
export function buildReport(): string {
  const p = P();
  return composeReport(p.evidence, p.notes, { prompts: p.prompts });
}
