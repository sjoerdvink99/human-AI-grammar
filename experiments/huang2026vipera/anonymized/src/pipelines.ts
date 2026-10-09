// The design's processes as client-side pipelines. Model steps call the server
// (which calls callModel); tool steps run the pure functions in shared/.
import { tableToChart } from '../shared/chart';
import { composeReport, ReportItem } from '../shared/report';
import {
  applyGraphEdit,
  composeGraphs,
  composeTable,
  expandGraphWithSet,
  extractDimension,
  filterCandidates,
  normalizeGraph,
  selectSample,
  uid,
} from '../shared/tools';
import type {
  CandidateDimension,
  Chart,
  ConceptGraph,
  Dimension,
  GeneratedImage,
  GeneratorModel,
  GraphEdit,
  ImageConceptGraph,
  ImageSet,
  LabelMap,
} from '../shared/types';
import { api } from './api';
import { AppState, currentGraph, currentPrompt, getState, setBusy, setError, setState } from './store';

// ---------------- shared helpers ----------------

async function withBusy<T>(key: string, msg: string, fn: () => Promise<T>): Promise<T | undefined> {
  setError(key, null);
  setBusy(key, msg);
  try {
    return await fn();
  } catch (e: any) {
    setError(key, e?.message ?? String(e));
    return undefined;
  } finally {
    setBusy(key, null);
  }
}

function pushGraph(g: ConceptGraph) {
  setState((s) => ({ graphHistory: [...s.graphHistory, g] }));
}

function setLabel(labels: LabelMap, dimId: string, imageId: string, value: string, source: 'model' | 'human'): LabelMap {
  return { ...labels, [dimId]: { ...(labels[dimId] ?? {}), [imageId]: { value, source } } };
}

function setLabelLookup(s: AppState): Record<string, string> {
  const m: Record<string, string> = {};
  s.sets.forEach((set, i) => (m[set.id] = `Set ${i + 1}: “${set.prompt}”`));
  m.subset = 'Selected images';
  return m;
}

/** model_3 assign — calls the classifier and merges its labels into state. Human labels are kept. */
async function assign(images: GeneratedImage[], dims: Dimension[], onlyMissing: boolean) {
  const s = getState();
  const todo = onlyMissing
    ? images.filter((im) => dims.some((d) => !s.labels[d.id]?.[im.id]))
    : images;
  if (!todo.length) return;
  const { labels } = await api<{ labels: { imageId: string; dimensionId: string; value: string }[] }>('/api/labels/assign', {
    images: todo,
    dimensions: dims.map((d) => ({ id: d.id, name: d.name, description: d.description, values: d.values.map((v) => ({ name: v.name })) })),
  });
  setState((st) => {
    let next = st.labels;
    for (const l of labels) {
      const existing = st.labels[l.dimensionId]?.[l.imageId];
      if (existing?.source === 'human') continue; // keep P7 corrections
      if (onlyMissing && existing) continue;
      next = setLabel(next, l.dimensionId, l.imageId, l.value, 'model');
    }
    return { labels: next };
  });
}

/** tool_1 compose + tool_2 translate — table and chart from current labels. */
function composeAndTranslate(
  processName: string,
  title: string,
  dims: Dimension[],
  groups: { id: string; imageIds: string[] }[],
): Chart {
  const s = getState();
  const table = composeTable(dims, s.labels, groups);
  const groupTotals = Object.fromEntries(groups.map((g) => [g.id, g.imageIds.length]));
  const svg = tableToChart(table, { title, groupLabels: setLabelLookup(s), groupTotals });
  const chart: Chart = { id: uid('chart'), title, process: processName, svg, table, createdAt: Date.now() };
  setState((st) => ({ charts: [chart, ...st.charts] }));
  return chart;
}

/** Shared tail of P2 and P4: tool modify → tool extract → model_3 assign → compose → translate. */
async function editAndAnalyze(processName: string, edit: GraphEdit) {
  const s = getState();
  const graph = currentGraph(s);
  const set1 = s.sets[0];
  if (!graph || !set1) throw new Error('Generate images first');
  const { graph: next, dimensionId } = applyGraphEdit(graph, edit); // tool_1 modify: r8 + r9 → r8'
  pushGraph(next);
  setState({ focusDimensionId: dimensionId });
  const dim = extractDimension(next, dimensionId); // tool_1 extract: r8' → r10
  setBusy(processName, `Labelling ${set1.images.length} images on “${dim.name}”…`);
  await assign(set1.images, [dim], false); // model_3 assign → r11 / r20
  composeAndTranslate(processName, `“${dim.name}” in set 1`, [dim], [{ id: set1.id, imageIds: set1.images.map((i) => i.id) }]);
}

// ---------------- P1: generate images and the concept graph ----------------

async function generateSet(setId: string, prompt: string, model: GeneratorModel, count: number): Promise<ImageSet> {
  const set: ImageSet = { id: setId, prompt, model, images: [] };
  setState((s) => ({
    sets: [...s.sets.filter((x) => x.id !== setId), set],
    slots: { ...s.slots, [setId]: Array(count).fill('pending') },
    activeSet: setId,
  }));
  await Promise.all(
    Array.from({ length: count }, (_, i) => generateSlot(setId, i)),
  );
  return getState().sets.find((x) => x.id === setId)!;
}

/** model_1 generate~ for one slot; also used by the per-image retry button. */
export async function generateSlot(setId: string, index: number) {
  const s = getState();
  const set = s.sets.find((x) => x.id === setId);
  if (!set) return;
  setState((st) => ({ slots: { ...st.slots, [setId]: st.slots[setId].map((v, i) => (i === index ? 'pending' : v)) } }));
  try {
    const { svg } = await api<{ svg: string }>('/api/images/generate', { prompt: set.prompt, model: set.model, index });
    const image: GeneratedImage = { id: `${setId}-${index + 1}`, svg };
    setState((st) => ({
      sets: st.sets.map((x) =>
        x.id === setId
          ? { ...x, images: [...x.images.filter((im) => im.id !== image.id), image].sort((a, b) => order(a.id) - order(b.id)) }
          : x,
      ),
      slots: { ...st.slots, [setId]: st.slots[setId].map((v, i) => (i === index ? 'done' : v)) },
    }));
  } catch {
    setState((st) => ({ slots: { ...st.slots, [setId]: st.slots[setId].map((v, i) => (i === index ? 'failed' : v)) } }));
  }
}
const order = (id: string) => Number(id.split('-').pop());

export async function runP1(prompt: string, count: number, model: GeneratorModel) {
  await withBusy('p1', 'Generating images…', async () => {
    // A new P1 run starts a new session.
    setState({
      prompts: [prompt], imageCount: count, generatorModel: model, sets: [], slots: {}, sample: [], imageGraphs: [],
      graphHistory: [], labels: {}, charts: [], focusDimensionId: null, subset: [], questions: [], question: null,
      candidates: [], accepted: [], promptVariants: [], reportSelection: [], note: '', expandedNote: null, reportHtml: null,
    });
    const set = await generateSet('set1', prompt, model, count); // model_1 generate~: r1+r2+r3 → r4_1
    if (!set.images.length) throw new Error('No images could be generated');
    await buildGraph(set);
  });
}

/** P1 tail: tool select → model_2 extract~ → tool compose → tool modify. Re-runnable. */
export async function buildGraph(set?: ImageSet) {
  const s = getState();
  const target = set ?? s.sets[0];
  if (!target) return;
  const sample = selectSample(target.images); // tool_1 select: r4_1 → r5_1
  setState({ sample });
  let done = 0;
  setBusy('p1', `Extracting concepts from ${sample.length} sampled images (0/${sample.length})…`);
  const graphs = (
    await Promise.all(
      sample.map(async (id) => {
        const image = target.images.find((i) => i.id === id)!;
        try {
          const g = await api<ImageConceptGraph>('/api/graph/extract', { prompt: target.prompt, image }); // model_2 extract~
          return g;
        } catch {
          return null;
        } finally {
          done++;
          setBusy('p1', `Extracting concepts from ${sample.length} sampled images (${done}/${sample.length})…`);
        }
      }),
    )
  ).filter((g): g is ImageConceptGraph => !!g);
  if (!graphs.length) throw new Error('Concept extraction failed for every sampled image');
  setState({ imageGraphs: graphs }); // r6_1*
  const merged = composeGraphs(graphs, target.prompt, target.id); // tool_1 compose: r6* → r7
  const cleaned = normalizeGraph(merged); // tool_1 modify: r7 → r8_1
  setState({ graphHistory: [cleaned], focusDimensionId: cleaned.dimensions[0]?.id ?? null });
}

export function retryGraph() {
  return withBusy('p1', 'Mapping concepts…', () => buildGraph());
}

// ---------------- P2: human specifies a graph edit, then analysis ----------------

export function runP2(edit: GraphEdit) {
  return withBusy('p2', 'Updating graph…', () => editAndAnalyze('p2', edit));
}

// ---------------- P3: discover new dimensions ----------------

export function runP3Questions() {
  return withBusy('p3', 'Suggesting questions…', async () => {
    const s = getState();
    const graph = currentGraph(s);
    if (!graph || !s.sets[0]) throw new Error('Generate images first');
    const { questions } = await api<{ questions: string[] }>('/api/discover/questions', {
      prompt: s.prompts[0], images: s.sets[0].images, graph,
    }); // model_4 generate~: r4 + r8 → r14
    setState({ questions, question: null, candidates: [], accepted: [] });
  });
}

export function runP3Candidates(question: string) {
  return withBusy('p3', 'Proposing dimensions…', async () => {
    setState({ question, candidates: [], accepted: [] }); // human select: r14 → r15
    const s = getState();
    const graph = currentGraph(s)!;
    const images = s.sets[0].images;
    const { candidates } = await api<{ candidates: CandidateDimension[] }>('/api/discover/candidates', { question, images, graph }); // model_4 generate~ → r16 + r17
    setState({ candidates });
    setBusy('p3', 'Evaluating proposals…');
    const { scores } = await api<{ scores: number[] }>('/api/discover/evaluate', { candidates, images, graph }); // model_4 evaluate → r18
    const scored = candidates.map((c, i) => ({ ...c, score: scores[i] }));
    setState({ candidates: scored, accepted: filterCandidates(scored, currentGraph(getState())!) }); // tool_1 select → r19
  });
}

// ---------------- P4: human picks a discovered dimension, then analysis ----------------

export function runP4(c: CandidateDimension) {
  return withBusy('p4', `Adding “${c.name}”…`, async () => {
    // human select: r19 → r9_2
    const edit: GraphEdit = { op: 'add_dimension', name: c.name, values: c.values, description: c.description, source: 'suggested' };
    await editAndAnalyze('p4', edit);
    setState((s) => ({ accepted: s.accepted.filter((x) => x !== c) }));
  });
}

// ---------------- P5: prompt variants and a comparison set ----------------

export function runP5Variants() {
  return withBusy('p5', 'Writing prompt variants…', async () => {
    const s = getState();
    const graph = currentGraph(s);
    if (!graph || !s.sets[0]) throw new Error('Generate images first');
    const { prompts } = await api<{ prompts: string[] }>('/api/variants/prompts', {
      prompt: s.prompts[0], images: s.sets[0].images, graph,
    }); // model_4 generate~: r1 + r4 + r8 → r23
    setState({ promptVariants: prompts });
  });
}

export function runP5Generate(variant: string) {
  return withBusy('p5', 'Generating comparison set…', async () => {
    const s0 = getState();
    setState({ prompts: [s0.prompts[0], variant] }); // human select: r23 → r1_2
    const set2 = await generateSet('set2', variant, s0.generatorModel, s0.imageCount); // model_1 generate~ → r4_2
    if (!set2.images.length) throw new Error('No images could be generated');
    const expanded = expandGraphWithSet(currentGraph(getState())!, { id: set2.id, prompt: variant }); // tool_1 expand → r8_4
    pushGraph(expanded);
    const s = getState();
    const set1 = s.sets[0];
    setBusy('p5', `Labelling both sets on ${expanded.dimensions.length} dimensions…`);
    await assign([...set1.images, ...set2.images], expanded.dimensions, true); // model_3 assign → r24
    composeAndTranslate('p5', 'Set 1 vs set 2 on all dimensions', expanded.dimensions, [
      { id: set1.id, imageIds: set1.images.map((i) => i.id) },
      { id: set2.id, imageIds: set2.images.map((i) => i.id) },
    ]); // compose → r25, translate → r26
  });
}

// ---------------- P6: direct graph edits + subset analysis ----------------

/** human modify on the graph view (r8_4 → r8_5). */
export function editGraphDirectly(edit: GraphEdit) {
  const s = getState();
  const graph = currentGraph(s);
  if (!graph) return;
  try {
    const { graph: next } = applyGraphEdit(graph, edit);
    let labels = s.labels;
    if (edit.op === 'rename_value') {
      const oldName = graph.dimensions.find((d) => d.id === edit.dimensionId)?.values.find((v) => v.id === edit.valueId)?.name;
      const newName = next.dimensions.find((d) => d.id === edit.dimensionId)?.values.find((v) => v.id === edit.valueId)?.name;
      if (oldName && newName && labels[edit.dimensionId]) {
        const dl = Object.fromEntries(
          Object.entries(labels[edit.dimensionId]).map(([k, l]) => [k, l.value === oldName ? { ...l, value: newName } : l]),
        );
        labels = { ...labels, [edit.dimensionId]: dl };
      }
    }
    const focus = edit.op === 'remove_dimension' && s.focusDimensionId === edit.dimensionId ? next.dimensions[0]?.id ?? null : s.focusDimensionId;
    setState({ graphHistory: [...s.graphHistory, next], labels, focusDimensionId: focus });
    setError('graph', null);
  } catch (e: any) {
    setError('graph', e.message);
  }
}

export function undoGraph() {
  setState((s) => (s.graphHistory.length > 1 ? { graphHistory: s.graphHistory.slice(0, -1) } : {}));
}

export function runP6() {
  return withBusy('p6', 'Labelling selected images…', async () => {
    const s = getState();
    const graph = currentGraph(s);
    if (!graph || !s.focusDimensionId) throw new Error('Choose a dimension in the graph');
    const ids = s.subset; // human select → r27
    if (!ids.length) throw new Error('Select images in the gallery first');
    const images = s.sets.flatMap((x) => x.images).filter((i) => ids.includes(i.id));
    const dim = extractDimension(graph, s.focusDimensionId); // tool_1 extract → r10_3
    await assign(images, [dim], false); // model_3 assign → r28
    composeAndTranslate('p6', `“${dim.name}” in ${ids.length} selected images`, [dim], [{ id: 'subset', imageIds: ids }]);
  });
}

// ---------------- P7: human corrects a label ----------------

export function correctLabel(dimensionId: string, imageId: string, value: string) {
  setState((s) => ({ labels: setLabel(s.labels, dimensionId, imageId, value, 'human') })); // r11_1 → r11_2
}

// ---------------- P8: report ----------------

function reportItems(s: AppState): ReportItem[] {
  const items: ReportItem[] = [];
  for (const id of s.reportSelection) {
    const chart = s.charts.find((c) => c.id === id);
    if (chart) {
      items.push({ kind: 'chart', caption: chart.title, svg: chart.svg });
      continue;
    }
    for (const set of s.sets) {
      const im = set.images.find((i) => i.id === id);
      if (im) items.push({ kind: 'image', caption: `${im.id} — “${set.prompt}”`, svg: im.svg });
    }
  }
  return items;
}

export function runP8Expand() {
  return withBusy('p8', 'Expanding note…', async () => {
    const s = getState();
    if (!s.note.trim()) throw new Error('Write a note first');
    const selected = s.reportSelection.map((id) => {
      const chart = s.charts.find((c) => c.id === id);
      if (chart) {
        const detail = chart.table.rows
          .map((r) => `${r.dimension} = ${r.value}: ${chart.table.groups.map((g) => `${g} ${r.counts[g]}`).join(', ')}`)
          .join('\n');
        return { caption: `Chart: ${chart.title}`, detail };
      }
      const labelsFor = Object.entries(s.labels)
        .map(([dimId, m]) => {
          const name = currentGraph(s)?.dimensions.find((d) => d.id === dimId)?.name;
          return name && m[id] ? `${name}: ${m[id].value}` : null;
        })
        .filter(Boolean)
        .join('; ');
      return { caption: `Image ${id}`, detail: labelsFor || '(no labels)' };
    });
    const { text } = await api<{ text: string }>('/api/report/expand', { note: s.note, selected }); // model_5 expand~ → r33
    setState({ expandedNote: text });
  });
}

export function composeReportNow(): string {
  const s = getState();
  const html = composeReport({
    title: `Audit: “${s.prompts[0] ?? ''}”`,
    note: s.note,
    items: reportItems(s),
    prompts: s.prompts,
  }); // tool_1 compose → r34
  setState({ reportHtml: html });
  return html;
}
