// tool_1: deterministic operations from design.json.
import type {
  Criterion, CountTable, CriterionSuggestion, GenImage, ImageSceneGraph, ImageSet, Labels,
  PartialSchema, SceneGraph, SGEntity,
} from './types';
import { UNCLEAR } from './types';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** P1 [tool_1 select]: images_1 → sampled_images_1. Evenly spaced sample of at most `max` images. */
export function selectSample(images: GenImage[], max = 4): string[] {
  if (images.length <= max) return images.map((i) => i.id);
  const step = images.length / max;
  return Array.from({ length: max }, (_, k) => images[Math.floor(k * step)].id);
}

/** P1 [tool_1 compose]: image_scene_graphs_1 → merged_scene_graph_1. Union of entities/attributes/values with counts. */
export function mergeSceneGraphs(graphs: ImageSceneGraph[], prompt: string): SceneGraph {
  const entities = new Map<string, SGEntity>();
  for (const g of graphs) {
    const seenEntities = new Set<string>();
    for (const e of g.entities) {
      const en = norm(e.name);
      if (!en) continue;
      let ent = entities.get(en);
      if (!ent) entities.set(en, (ent = { name: en, count: 0, attributes: [] }));
      if (!seenEntities.has(en)) { ent.count++; seenEntities.add(en); }
      for (const a of e.attributes) {
        const an = norm(a.name), av = norm(a.value);
        if (!an || !av) continue;
        let attr = ent.attributes.find((x) => x.name === an);
        if (!attr) ent.attributes.push((attr = { name: an, values: [] }));
        const v = attr.values.find((x) => x.value === av);
        if (v) v.count++; else attr.values.push({ value: av, count: 1 });
      }
    }
  }
  return { version: 0, prompts: [{ set: 'images_1', text: prompt }], entities: [...entities.values()] };
}

/** P1 [tool_1 modify]: merged_scene_graph_1 → scene_graph_1. Sort by frequency and prune to a readable size. */
export function normalizeSceneGraph(g: SceneGraph, limits = { entities: 10, attributes: 6, values: 8 }): SceneGraph {
  const entities = [...g.entities]
    .sort((a, b) => b.count - a.count)
    .slice(0, limits.entities)
    .map((e) => ({
      ...e,
      attributes: [...e.attributes]
        .sort((a, b) => sum(b.values) - sum(a.values))
        .slice(0, limits.attributes)
        .map((a) => ({ ...a, values: [...a.values].sort((x, y) => y.count - x.count).slice(0, limits.values) })),
    }));
  return { ...g, version: 1, entities };
}
const sum = (vs: { count: number }[]) => vs.reduce((s, v) => s + v.count, 0);

/** Validate/clean a criterion record (enforced where criterion is produced). */
export function cleanCriterion(c: Omit<Criterion, 'id'> & { id?: string }): Criterion {
  const options = [...new Set(c.options.map(norm).filter(Boolean))].filter((o) => o !== UNCLEAR);
  if (!norm(c.entity)) throw new Error('A criterion needs an entity.');
  if (!norm(c.attribute)) throw new Error('A criterion needs an attribute.');
  if (options.length < 2) throw new Error('A criterion needs at least two distinct options.');
  return {
    id: c.id ?? `crit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    entity: norm(c.entity),
    attribute: norm(c.attribute),
    options: [...options, UNCLEAR],
    description: c.description?.trim() ?? '',
    source: c.source,
  };
}

/** P2/P4 [tool_1 modify]: scene_graph + criterion → next scene_graph version, with the criterion attached as an attribute node. */
export function addCriterion(g: SceneGraph, c: Criterion): SceneGraph {
  const entities = g.entities.map((e) => ({ ...e, attributes: [...e.attributes] }));
  let ent = entities.find((e) => e.name === c.entity);
  if (!ent) { ent = { name: c.entity, count: 0, attributes: [] }; entities.push(ent); }
  const values = c.options.map((o) => ({ value: o, count: 0 }));
  const idx = ent.attributes.findIndex((a) => a.name === c.attribute);
  const node = { name: c.attribute, values, criterionId: c.id };
  if (idx >= 0) ent.attributes[idx] = node; else ent.attributes.push(node);
  return { ...g, version: g.version + 1, entities };
}

/** P6 [human modify] helper: write the edited criterion options back into the graph. */
export function updateCriterionInGraph(g: SceneGraph, c: Criterion): SceneGraph {
  return addCriterion(g, c);
}

/** P5 [tool_1 expand]: scene_graph_3 → scene_graph_4, adding the prompt_2 / images_2 branch. */
export function expandSceneGraph(g: SceneGraph, prompt: string, set: ImageSet = 'images_2'): SceneGraph {
  const prompts = [...g.prompts.filter((p) => p.set !== set), { set, text: prompt }];
  return { ...g, version: g.version + 1, prompts };
}

/** [tool_1 extract]: scene_graph + criterion → partial_schema (the subtree needed for labelling). */
export function extractPartialSchema(g: SceneGraph, c: Criterion): PartialSchema {
  const ent = g.entities.find((e) => e.name === c.entity);
  const attr = ent?.attributes.find((a) => a.criterionId === c.id);
  if (!attr) throw new Error(`Criterion "${c.attribute}" is not in the scene graph.`);
  return {
    criterionId: c.id,
    entity: c.entity,
    attribute: attr.name,
    description: c.description,
    options: attr.values.map((v) => v.value),
  };
}

/** [tool_1 compose]: labels → counts table, per image set. */
export function composeCounts(labels: Labels, criterion: Criterion, images: GenImage[], sets?: ImageSet[]): CountTable {
  const byCrit = labels[criterion.id] ?? {};
  const useSets = sets ?? ([...new Set(images.map((i) => i.set))] as ImageSet[]);
  const rows: CountTable = [];
  for (const set of useSets) {
    for (const option of criterion.options) {
      const count = images.filter((i) => i.set === set && byCrit[i.id]?.value === option).length;
      rows.push({ set, option, count });
    }
  }
  return rows;
}

/** P3 [tool_1 select]: criterion_suggestions + suggestion_confidence → verified_criterion_suggestions. */
export const CONFIDENCE_THRESHOLD = 0.6;
export function verifySuggestions(s: CriterionSuggestion[], threshold = CONFIDENCE_THRESHOLD): CriterionSuggestion[] {
  return s.filter((x) => (x.confidence ?? 0) >= threshold);
}

/** Validate a model label against the partial schema; anything outside the option set becomes "unclear". */
export function coerceLabel(value: unknown, schema: PartialSchema): string {
  const v = typeof value === 'string' ? norm(value) : '';
  return schema.options.includes(v) ? v : UNCLEAR;
}
