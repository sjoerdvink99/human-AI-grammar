// tool_1 — deterministic operations of the design (select, compose, modify,
// extract, expand). Pure functions; used by the client.
import {
  CandidateDimension,
  ConceptGraph,
  Dimension,
  DistributionTable,
  GeneratedImage,
  GraphEdit,
  ImageConceptGraph,
  LabelMap,
  OTHER_VALUE,
} from './types';

let counter = 0;
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

export const MAX_SAMPLE = 6;
export const MAX_DIMENSIONS = 10;
export const MAX_VALUES = 8;
export const CANDIDATE_THRESHOLD = 0.5;

/** P1 · tool_1 select: r4_1 → r5_1. Evenly spaced sample of images to send to the extractor. */
export function selectSample(images: GeneratedImage[], max = MAX_SAMPLE): string[] {
  if (images.length <= max) return images.map((i) => i.id);
  const step = images.length / max;
  return Array.from({ length: max }, (_, k) => images[Math.floor(k * step)].id);
}

/** P1 · tool_1 compose: r6_1* → r7_1. Union of per-image graphs into one graph. */
export function composeGraphs(graphs: ImageConceptGraph[], root: string, setId: string): ConceptGraph & { support: Record<string, number> } {
  const dims = new Map<string, { name: string; values: Map<string, string>; support: number }>();
  for (const g of graphs) {
    const seen = new Set<string>();
    for (const d of g.dimensions) {
      const key = norm(d.name);
      if (!key || !d.value?.trim()) continue;
      if (!dims.has(key)) dims.set(key, { name: d.name.trim(), values: new Map(), support: 0 });
      const entry = dims.get(key)!;
      entry.values.set(norm(d.value), d.value.trim());
      if (!seen.has(key)) entry.support += 1;
      seen.add(key);
    }
  }
  const support: Record<string, number> = {};
  const dimensions: Dimension[] = [...dims.entries()].map(([key, d]) => {
    const id = `dim-${slug(key)}`;
    support[id] = d.support;
    return {
      id,
      name: d.name,
      source: 'extracted',
      values: [...d.values.entries()].map(([vk, v]) => ({ id: `val-${slug(vk)}`, name: v })),
    };
  });
  return { version: 0, root, dimensions, sets: [{ id: setId, prompt: root }], support };
}

/** P1 · tool_1 modify: r7_1 → r8_1. Clean up the merged graph: lower-case names,
 *  keep the dimensions supported by most images, cap values per dimension. */
export function normalizeGraph(merged: ConceptGraph & { support?: Record<string, number> }): ConceptGraph {
  const support = merged.support ?? {};
  const dims = [...merged.dimensions]
    .sort((a, b) => (support[b.id] ?? 0) - (support[a.id] ?? 0))
    .slice(0, MAX_DIMENSIONS)
    .map((d) => ({
      ...d,
      name: norm(d.name),
      values: dedupeValues(d.values.map((v) => ({ ...v, name: norm(v.name) }))).slice(0, MAX_VALUES),
    }));
  return { version: 1, root: merged.root, dimensions: dims, sets: merged.sets };
}

function dedupeValues<T extends { name: string }>(values: T[]): T[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = norm(v.name);
    if (!k || k === OTHER_VALUE || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** P2/P4 · tool_1 modify: r8 + r9 → r8'. Applies a graph-edit record. Returns the
 *  new graph and the id of the dimension the edit targets. */
export function applyGraphEdit(graph: ConceptGraph, edit: GraphEdit): { graph: ConceptGraph; dimensionId: string } {
  const g: ConceptGraph = structuredClone(graph);
  g.version += 1;
  const find = (id: string) => {
    const d = g.dimensions.find((x) => x.id === id);
    if (!d) throw new Error(`Unknown dimension ${id}`);
    return d;
  };
  switch (edit.op) {
    case 'add_dimension': {
      const name = norm(edit.name);
      if (!name) throw new Error('Dimension name is required');
      const values = dedupeValues(edit.values.map((v) => ({ name: norm(v) })));
      if (values.length < 2) throw new Error('A dimension needs at least two distinct values');
      const existing = g.dimensions.find((d) => norm(d.name) === name);
      if (existing) {
        existing.values = dedupeValues([...existing.values, ...values.map((v) => ({ id: uid('val'), name: v.name }))]);
        return { graph: g, dimensionId: existing.id };
      }
      const dim: Dimension = {
        id: uid('dim'),
        name,
        description: edit.description,
        source: edit.source ?? 'user',
        values: values.map((v) => ({ id: uid('val'), name: v.name })),
      };
      g.dimensions.push(dim);
      return { graph: g, dimensionId: dim.id };
    }
    case 'add_values': {
      const d = find(edit.dimensionId);
      d.values = dedupeValues([...d.values, ...edit.values.map((v) => ({ id: uid('val'), name: norm(v) }))]);
      return { graph: g, dimensionId: d.id };
    }
    case 'rename_dimension': {
      const d = find(edit.dimensionId);
      if (!norm(edit.name)) throw new Error('Name is required');
      d.name = norm(edit.name);
      return { graph: g, dimensionId: d.id };
    }
    case 'rename_value': {
      const d = find(edit.dimensionId);
      const v = d.values.find((x) => x.id === edit.valueId);
      if (!v) throw new Error('Unknown value');
      if (!norm(edit.name)) throw new Error('Name is required');
      v.name = norm(edit.name);
      d.values = dedupeValues(d.values);
      return { graph: g, dimensionId: d.id };
    }
    case 'remove_dimension':
      g.dimensions = g.dimensions.filter((d) => d.id !== edit.dimensionId);
      return { graph: g, dimensionId: edit.dimensionId };
    case 'remove_value': {
      const d = find(edit.dimensionId);
      d.values = d.values.filter((v) => v.id !== edit.valueId);
      return { graph: g, dimensionId: d.id };
    }
  }
}

/** P2/P4/P6 · tool_1 extract: r8 → r10. The subtree for one dimension. */
export function extractDimension(graph: ConceptGraph, dimensionId: string): Dimension {
  const d = graph.dimensions.find((x) => x.id === dimensionId);
  if (!d) throw new Error('Dimension not found in graph');
  return structuredClone(d);
}

/** P5 · tool_1 expand: r8_3 + r4_2 → r8_4. Adds the new image set as a branch of the graph. */
export function expandGraphWithSet(graph: ConceptGraph, set: { id: string; prompt: string }): ConceptGraph {
  const g = structuredClone(graph);
  g.version += 1;
  g.sets = [...g.sets.filter((s) => s.id !== set.id), set];
  return g;
}

/** P3 · tool_1 select: r17 + r18 → r19. Keep well-scored candidates that are not already in the graph. */
export function filterCandidates(cands: CandidateDimension[], graph: ConceptGraph, threshold = CANDIDATE_THRESHOLD): CandidateDimension[] {
  const existing = new Set(graph.dimensions.map((d) => norm(d.name)));
  return cands
    .filter((c) => (c.score ?? 0) >= threshold && !existing.has(norm(c.name)) && c.values.length >= 2)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/** Validation of model_3 output: every label must be one of the dimension's values. */
export function coerceLabel(value: string, dim: { values: { name: string }[] }): string {
  const n = norm(value ?? '');
  const hit = dim.values.find((v) => norm(v.name) === n);
  return hit ? hit.name : OTHER_VALUE;
}

/** P2/P4/P5/P6 · tool_1 compose: labels → distribution table. */
export function composeTable(
  dimensions: Dimension[],
  labels: LabelMap,
  groups: { id: string; imageIds: string[] }[],
): DistributionTable {
  const rows: DistributionTable['rows'] = [];
  for (const d of dimensions) {
    const dl = labels[d.id] ?? {};
    for (const valueName of [...d.values.map((v) => v.name), OTHER_VALUE]) {
      const counts: Record<string, number> = {};
      for (const grp of groups) {
        counts[grp.id] = grp.imageIds.filter((id) => dl[id]?.value === valueName).length;
      }
      if (valueName === OTHER_VALUE && Object.values(counts).every((c) => c === 0)) continue;
      rows.push({ dimension: d.name, value: valueName, counts });
    }
  }
  return { columns: ['dimension', 'value', ...groups.map((g) => g.id)], rows, groups: groups.map((g) => g.id) };
}
