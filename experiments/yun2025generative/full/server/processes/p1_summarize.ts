// Process 1 — Summarize Source Pages
// (space_pages_1)* -> [model_1 compose]~ -> (space_pages_1)* + (page_summaries_1)*
// Triggered when documents are added to a space. Pages are also chunked and embedded
// on ingestion (stored by tool_1) so later processes can search them.
import { callModel, asObject, asString } from '../model.ts';
import { embed } from '../embed.ts';
import { chunkText } from '../processing.ts';
import { newId, now, save } from '../store.ts';
import type { Page, Space } from '../types.ts';

export function addPages(space: Space, docs: { title: string; text: string }[]): Page[] {
  const pages: Page[] = docs
    .filter((d) => d.text.trim())
    .map((d) => {
      const id = newId('pg_');
      return {
        id,
        title: d.title.trim() || 'Untitled',
        text: d.text,
        addedAt: now(),
        chunks: chunkText(d.text).map((text, index) => ({ id: newId('ch_'), pageId: id, index, text })),
        summaryStatus: 'pending' as const,
      };
    });
  space.pages.push(...pages);
  save();
  for (const p of pages) void ingestPage(p);
  return pages;
}

async function ingestPage(page: Page) {
  // page_vectors: model_2 translate, stored with the chunks (tool_1)
  try {
    const vecs = await embed(page.chunks.map((c) => `${page.title}\n${c.text}`));
    page.chunks.forEach((c, i) => (c.vector = vecs[i]));
    save();
  } catch (e) {
    console.warn('embedding failed', e);
  }
  await summarizePage(page);
}

/** model_1 compose: one page → page summary. */
export async function summarizePage(page: Page) {
  page.summaryStatus = 'running';
  page.summaryError = undefined;
  save();
  try {
    const text = page.text.length > 60_000 ? page.text.slice(0, 60_000) + '\n[...truncated]' : page.text;
    const out = await callModel(
      {
        op: 'p1.compose',
        system:
          'You summarize documents for knowledge workers who need a quick overview before reading the original. Be faithful to the source; do not add information.',
        prompt: `Document title: ${page.title}\n\n<document>\n${text}\n</document>\n\nWrite a concise overview of this document: 2-4 sentences of summary followed by up to 5 short key points.`,
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: '2-4 sentence overview' },
            keyPoints: { type: 'array', items: { type: 'string' }, maxItems: 5 },
          },
          required: ['summary', 'keyPoints'],
        },
      },
      (v) => {
        const o = asObject(v);
        const summary = asString(o.summary, 'summary');
        const keyPoints = Array.isArray(o.keyPoints) ? o.keyPoints.filter((k): k is string => typeof k === 'string').slice(0, 5) : [];
        return { summary, keyPoints };
      },
    );
    page.summary = out.summary + (out.keyPoints.length ? '\n\n' + out.keyPoints.map((k) => `• ${k}`).join('\n') : '');
    page.summaryStatus = 'done';
  } catch (e) {
    page.summaryStatus = 'error';
    page.summaryError = (e as Error).message;
  }
  save();
}
