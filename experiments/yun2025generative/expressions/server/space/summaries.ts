// Process 1: (space_pages_1)* -> [model_1 compose]~ -> (space_pages_1)* + (page_summaries_1)*
import type { PageSummary } from '../../shared/types.ts';
import { readJson, writeJson } from '../lib/db.ts';
import { callModel } from '../model/provider.ts';
import { bodyHash, listPages } from './store.ts';

const FILE = 'page_summaries.json';

export function listSummaries(): PageSummary[] {
  return readJson<PageSummary[]>(FILE, []);
}

export const SUMMARY_PROMPT = `You summarize pages of a team knowledge space (wiki). Write a faithful summary of 2-4 sentences that tells a colleague what the page covers and its key facts, decisions, or instructions. Use only information on the page. Do not start with "This page".`;

const SCHEMA = {
  type: 'object',
  properties: { summary: { type: 'string' } },
  required: ['summary'],
};

export async function summarizePages(opts: { pageIds?: string[]; force?: boolean }, log: (m: string) => void) {
  const pages = listPages().filter((p) => !opts.pageIds || opts.pageIds.includes(p.id));
  const existing = listSummaries();
  const todo = pages.filter((p) => opts.force || existing.find((s) => s.pageId === p.id)?.bodyHash !== bodyHash(p.body));
  log(`Summarizing ${todo.length} page(s)…`);
  let done = 0;
  const results = await Promise.all(
    todo.map(async (p) => {
      const out = await callModel<{ summary: string }>(
        {
          role: 'model_1',
          system: SUMMARY_PROMPT,
          prompt: `Page title: ${p.title}\n\nPage content:\n${p.body.slice(0, 20000)}`,
          schema: SCHEMA,
        },
        (v) => {
          const s = (v as { summary?: unknown }).summary;
          if (typeof s !== 'string' || s.trim().length < 10) throw new Error('Invalid summary');
          return { summary: s.trim() };
        },
      );
      log(`Summarized "${p.title}" (${++done}/${todo.length})`);
      return { pageId: p.id, summary: out.summary, bodyHash: bodyHash(p.body), createdAt: new Date().toISOString() };
    }),
  );
  const merged = [...listSummaries().filter((s) => !results.some((r) => r.pageId === s.pageId)), ...results];
  writeJson(FILE, merged);
  return merged;
}
