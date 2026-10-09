// Process 5: construct the abstract utterance dataset (model_2 generate, tool_1 compose).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { specToAnswers } from '../shared/config.ts';
import { SUBTASKS, formatAnswer } from '../shared/subtasks.ts';
import type { Triplet } from '../shared/types.ts';
import { callModelJSON } from './model.ts';
import { CONTEXTS, DATA_DIR } from './tables.ts';

const DATASET_FILE = path.join(DATA_DIR, 'dataset.json');

export const DEFAULT_ABSTRACTION_PROMPT = `Rewrite each request the way a real person would casually ask for this chart: more natural, vaguer, and incomplete.
Leave out details that can be inferred (chart type, sort order, the exact aggregation, exact column names) and use everyday words instead of column names, but keep the intent so the given chart is still a reasonable answer.`;

const SYSTEM_MODEL_2 = `You rewrite natural-language visualization requests for a training dataset. Follow the user's rewriting instructions exactly and reply with JSON only.`;

function describeTriplet(t: Triplet) {
  const ctx = CONTEXTS[t.tableId];
  const a = specToAnswers(t.spec, ctx);
  const chart = SUBTASKS.map((s) => `${s.label.slice(3)}: ${formatAnswer(s.id, a[s.id])}`).join('; ');
  return `id: ${t.id}\ntable: ${ctx.tableName} (columns: ${ctx.columns.map((c) => c.name).join(', ')})\noriginal request: ${JSON.stringify(t.utterance)}\nchart: ${chart}`;
}

/** model_2 generate~: sampled_triplets + abstraction_prompt → abstract_triplets (one new utterance per triplet) */
export async function abstractUtterances(sampled: Triplet[], prompt: string, round: number): Promise<Triplet[]> {
  const chunks: Triplet[][] = [];
  for (let i = 0; i < sampled.length; i += 8) chunks.push(sampled.slice(i, i + 8));
  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const raw = (await callModelJSON({
        role: 'model_2',
        system: SYSTEM_MODEL_2,
        prompt: `## Rewriting instructions\n${prompt}\n\n## Data–utterance–chart triplets\n${chunk.map(describeTriplet).join('\n\n')}\n\n## Output\nReturn JSON only: [{"id": "<triplet id>", "utterance": "<rewritten request>"}] with exactly one entry per triplet.`,
      })) as any;
      const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      // validate: ids must refer to the chunk, utterance must be a non-empty new string
      return chunk.flatMap((t) => {
        const hit = list.find((x) => x && x.id === t.id && typeof x.utterance === 'string' && x.utterance.trim());
        if (!hit || hit.utterance.trim() === t.utterance) return [];
        return [{ id: `${t.id}-r${round}`, tableId: t.tableId, utterance: hit.utterance.trim(), spec: t.spec, abstractOf: t.id, round, source: 'abstract' as const }];
      });
    }),
  );
  return results.flat();
}

/** tool_1 compose: abstract_triplets_1 + additional_abstract_triplets_1 → combined_abstract_triplets_1 */
export function combineAbstract(first: Triplet[], additional: Triplet[]): Triplet[] {
  const seen = new Set<string>();
  return [...first, ...additional].filter((t) => {
    const key = `${t.abstractOf}|${t.utterance.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** tool_1 compose: verified_abstract_triplets_1 + sampled originals → dataset_1 (persisted) */
export function composeDataset(verified: Triplet[], sampled: Triplet[]): Triplet[] {
  const dataset = [...sampled, ...verified];
  writeFileSync(DATASET_FILE, JSON.stringify(dataset, null, 1));
  return dataset;
}

export function loadDataset(): Triplet[] | null {
  return existsSync(DATASET_FILE) ? (JSON.parse(readFileSync(DATASET_FILE, 'utf8')) as Triplet[]) : null;
}
