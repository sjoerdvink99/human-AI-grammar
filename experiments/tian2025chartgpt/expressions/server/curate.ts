// Process 5: abstracting nvBench-style triplets with model_2 and composing the curated dataset.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Triplet } from '../shared/types.ts';
import { callModelJson, MODEL_2 } from './llm.ts';
import { extractTableContext, loadTable } from './tables.ts';

const DATASET_FILE = join(process.cwd(), 'data', 'runtime', 'dataset.json');

export function loadNvbenchTriplets(): Triplet[] {
  const raw: Triplet[] = JSON.parse(readFileSync(join(process.cwd(), 'data', 'nvbench_triplets.json'), 'utf8'));
  return raw.map((t) => ({ ...t, origin: 'nvbench' as const }));
}

export const DEFAULT_ABSTRACTION_PROMPT = `Rewrite each precise request into a more abstract request that a busy analyst would actually type.
- Do not name the chart type unless it is essential.
- Refer to columns by everyday words rather than exact column names where natural.
- Keep every filter, aggregation, sorting and limit the original implies, so the same chart still answers it.
- Vary the phrasing: questions, imperatives, short fragments.`;

/** model_2 generate~: sampled triplets + abstraction prompt -> abstract triplets (same table and VQL, new utterance). */
export async function abstractTriplets(sampled: Triplet[], prompt: string, perTriplet: number, avoid: Triplet[] = []): Promise<Triplet[]> {
  const ctxs = new Map<string, string>();
  for (const t of sampled)
    if (!ctxs.has(t.table)) {
      const c = extractTableContext(loadTable(t.table));
      ctxs.set(t.table, c.columns.map((col) => `${col.name} (${col.type})`).join(', '));
    }
  const full = `${prompt}

Write ${perTriplet} abstract version(s) for each item. Each item has an id, its table's columns, the original request and the visualization query it must still match.
${sampled.map((t) => `- id: ${t.id}\n  table: ${t.table} [${ctxs.get(t.table)}]\n  original: "${t.utterance}"\n  query: ${t.vql}`).join('\n')}
${avoid.length ? `\nDo not repeat these already written versions:\n${avoid.map((a) => `- "${a.utterance}"`).join('\n')}\n` : ''}
Return JSON only: {"items": [{"id": <item id>, "utterances": [<string>, ...]}]}`;

  const byId = new Map(sampled.map((t) => [t.id, t]));
  return callModelJson(MODEL_2, full, (out) => {
    const result: Triplet[] = [];
    for (const item of out?.items ?? []) {
      const src = byId.get(item.id);
      if (!src) continue;
      (item.utterances ?? []).slice(0, perTriplet).forEach((u: unknown, i: number) => {
        if (typeof u !== 'string' || !u.trim()) return;
        result.push({ id: `${src.id}-a${Date.now().toString(36)}${i}`, sourceId: src.id, table: src.table, vql: src.vql, utterance: u.trim(), origin: 'abstract' });
      });
    }
    if (!result.length) throw new Error('no abstract utterances returned');
    return result;
  });
}

/** tool_1 compose: abstract + additional -> combined (dedupe by utterance) */
export function combine(a: Triplet[], b: Triplet[]): Triplet[] {
  const seen = new Set<string>();
  return [...a, ...b].filter((t) => {
    const k = t.utterance.toLowerCase().replace(/\W+/g, ' ').trim();
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** tool_1 compose: sampled + verified abstract -> dataset_1 */
export function composeDataset(sampled: Triplet[], verified: Triplet[]): Triplet[] {
  return combine(sampled, verified);
}

/** dataset_1 is persisted; before any curation, the raw nvBench sample is the seed dataset. */
export function loadDataset(): Triplet[] {
  if (existsSync(DATASET_FILE)) return JSON.parse(readFileSync(DATASET_FILE, 'utf8'));
  return loadNvbenchTriplets().map((t) => ({ ...t, origin: 'seed' as const }));
}
export function saveDataset(d: Triplet[]) {
  writeFileSync(DATASET_FILE, JSON.stringify(d, null, 2));
}
export const hasCuratedDataset = () => existsSync(DATASET_FILE);
