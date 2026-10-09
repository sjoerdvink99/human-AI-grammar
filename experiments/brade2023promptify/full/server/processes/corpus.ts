/**
 * Process 4 — Prepare style retrieval corpus.
 *   (diffusiondb_1: artifact tabular) -> [tool_1 select] -> (community_prompts_1)*
 *   -> [model_2 translate] -> (community_prompts_1)* + (community_embeddings_1)*
 * Also prepares CLIP text embeddings of modifier_corpus_1 for model_4 matching (process 8/13).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildRows, type DiffusionDbRow } from '../../scripts/build-diffusiondb.js';
import { embedSentences, clipEmbedTexts } from '../providers/embeddings.js';
import { MODIFIER_CORPUS } from '../data/modifiers.js';

export const FILTER = { maxPromptNsfw: 0.1, maxImageNsfw: 0.2, minModifiers: 3, maxModifiers: 10 };

/** tool_1 select: keep safe prompts with enough (but not too many) style modifiers. */
export function selectCommunityPrompts(rows: DiffusionDbRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const nMods = r.prompt.split(',').length - 1;
    if (r.prompt_nsfw > FILTER.maxPromptNsfw || r.image_nsfw > FILTER.maxImageNsfw) continue;
    if (nMods < FILTER.minModifiers || nMods > FILTER.maxModifiers) continue;
    const key = r.prompt.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r.prompt.trim());
  }
  return out;
}

export interface Corpus {
  communityPrompts: string[];
  communityEmbeddings: number[][];
  modifierCorpus: string[];
  modifierEmbeddings: number[][]; // CLIP text space
}

const DATA = path.resolve('data');

async function cached<T>(name: string, key: string, make: () => Promise<T>): Promise<T> {
  const file = path.join(DATA, `${name}.cache.json`);
  if (fs.existsSync(file)) {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (c.key === key) return c.value as T;
  }
  const value = await make();
  fs.writeFileSync(file, JSON.stringify({ key, value }));
  return value;
}

const hash = (xs: string[]) => crypto.createHash('sha1').update(xs.join('\n')).digest('hex');

let corpus: Promise<Corpus> | null = null;

export function getCorpus(): Promise<Corpus> {
  corpus ??= (async () => {
    fs.mkdirSync(DATA, { recursive: true });
    const dbFile = path.join(DATA, 'diffusiondb.json');
    if (!fs.existsSync(dbFile)) fs.writeFileSync(dbFile, JSON.stringify(buildRows(8000)));
    const rows: DiffusionDbRow[] = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    const communityPrompts = selectCommunityPrompts(rows);
    console.log(`[corpus] ${rows.length} rows -> ${communityPrompts.length} community prompts after filtering`);
    const communityEmbeddings = await cached('community_embeddings', hash(communityPrompts), () =>
      embedSentences(communityPrompts),
    );
    const modifierEmbeddings = await cached('modifier_embeddings', hash(MODIFIER_CORPUS), () =>
      clipEmbedTexts(MODIFIER_CORPUS.map((m) => `an image, ${m}`)),
    );
    console.log('[corpus] embeddings ready');
    return { communityPrompts, communityEmbeddings, modifierCorpus: MODIFIER_CORPUS, modifierEmbeddings };
  })();
  corpus.catch(() => (corpus = null));
  return corpus;
}
