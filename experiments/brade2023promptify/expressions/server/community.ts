// P4: diffusiondb_1 → [tool_1 select] → community_prompts_1* → [model_2 translate] → community_embeddings_1*
// P5 (part): [tool_2 match] style_embedding against community_embeddings → retrieved_examples*
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { model2Embed } from './models';
import { topKCosine } from '../shared/geometry';

const DATA_DIR = path.resolve(import.meta.dirname, '../data');
const CACHE_FILE = path.join(DATA_DIR, 'cache', 'community_embeddings.json');

/** Minimal RFC-4180 CSV parser (quoted fields, doubled quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

/** tool_1 select: rows of the table → cleaned, de-duplicated community prompts. */
export function selectCommunityPrompts(rows: Record<string, string>[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const p = (r.prompt ?? '').replace(/\s+/g, ' ').trim();
    const key = p.toLowerCase();
    if (p.length < 15 || p.length > 400 || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

interface CommunityState {
  status: 'loading' | 'ready' | 'error';
  error?: string;
  prompts: string[];
  embeddings: number[][];
}

export const community: CommunityState = { status: 'loading', prompts: [], embeddings: [] };

export async function loadCommunity(): Promise<void> {
  try {
    const rows = parseCsv(fs.readFileSync(path.join(DATA_DIR, 'diffusiondb_sample.csv'), 'utf8'));
    const prompts = selectCommunityPrompts(rows);
    const hash = createHash('sha1').update(prompts.join('\n')).digest('hex');
    let embeddings: number[][] | undefined;
    if (fs.existsSync(CACHE_FILE)) {
      const cached = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      if (cached.hash === hash) embeddings = cached.embeddings;
    }
    if (!embeddings) {
      console.log(`[P4] embedding ${prompts.length} community prompts with model_2 …`);
      const batches: string[][] = [];
      for (let i = 0; i < prompts.length; i += 20) batches.push(prompts.slice(i, i + 20));
      const parts = await Promise.all(batches.map((b) => model2Embed(b)));
      embeddings = parts.flat();
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify({ hash, embeddings }));
    }
    Object.assign(community, { status: 'ready', prompts, embeddings });
    console.log(`[P4] community prompts ready (${prompts.length})`);
  } catch (e) {
    Object.assign(community, { status: 'error', error: (e as Error).message });
    console.error('[P4] failed:', (e as Error).message);
  }
}

/** P5 model_2 translate + tool_2 match */
export async function retrieveExamples(atomicStyle: string, k = 6): Promise<{ styleEmbedding: number[]; retrievedExamples: { prompt: string; score: number }[] }> {
  if (community.status !== 'ready') throw new Error(`community prompts are ${community.status}${community.error ? `: ${community.error}` : ''}`);
  const [styleEmbedding] = await model2Embed([atomicStyle]);
  const hits = topKCosine(styleEmbedding, community.embeddings, k);
  return { styleEmbedding, retrievedExamples: hits.map((h) => ({ prompt: community.prompts[h.index], score: h.score })) };
}
