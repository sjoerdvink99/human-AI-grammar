// space_pages storage, chunking, and the page_vectors index (process 3, model_2 translate).
import { createHash } from 'node:crypto';
import type { Chunk, SpacePage } from '../../shared/types.ts';
import { newId, readJson, writeJson } from '../lib/db.ts';
import { embed } from '../model/provider.ts';

const PAGES = 'space_pages.json';
const INDEX = 'page_vectors.json';

export const bodyHash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

export function listPages(): SpacePage[] {
  return readJson<SpacePage[]>(PAGES, []);
}

export function getPage(id: string) {
  return listPages().find((p) => p.id === id);
}

export function savePages(pages: SpacePage[]) {
  writeJson(PAGES, pages);
}

export function upsertPage(input: { id?: string; title: string; body: string }): SpacePage {
  const pages = listPages();
  const title = input.title.trim() || 'Untitled';
  const body = input.body.replace(/\r\n/g, '\n').trim();
  if (!body) throw new Error('Page body is empty');
  const existing = input.id ? pages.find((p) => p.id === input.id) : undefined;
  const page: SpacePage = { id: existing?.id ?? newId(), title, body, updatedAt: new Date().toISOString() };
  savePages(existing ? pages.map((p) => (p.id === page.id ? page : p)) : [...pages, page]);
  return page;
}

export function deletePage(id: string) {
  savePages(listPages().filter((p) => p.id !== id));
}

/** Convert uploaded HTML into plain text (tool-level parsing). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Split a page into passages of roughly 60–160 words, respecting paragraphs. */
export function chunkPage(page: SpacePage): Chunk[] {
  const paras = page.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: Chunk[] = [];
  let buf: string[] = [];
  let words = 0;
  const flush = () => {
    if (!buf.length) return;
    const text = buf.join('\n\n');
    chunks.push({ id: `${page.id}:${chunks.length}`, pageId: page.id, pageTitle: page.title, text });
    buf = [];
    words = 0;
  };
  for (const p of paras) {
    const w = p.split(/\s+/).length;
    if (w > 200) {
      flush();
      const sentences = p.split(/(?<=[.!?])\s+/);
      for (const s of sentences) {
        buf.push(s);
        words += s.split(/\s+/).length;
        if (words > 140) flush();
      }
      flush();
      continue;
    }
    if (words + w > 160) flush();
    buf.push(p);
    words += w;
  }
  flush();
  return chunks;
}

interface IndexEntry {
  hash: string;
  vector: number[];
}

/**
 * page_vectors: embed every chunk of every page (model_2 translate).
 * Vectors are cached per chunk text hash so unchanged information is not recomputed.
 */
export async function ensureSpaceIndex(log?: (m: string) => void): Promise<{ chunks: Chunk[]; vectors: number[][] }> {
  const pages = listPages();
  const chunks = pages.flatMap(chunkPage);
  const index = readJson<Record<string, IndexEntry>>(INDEX, {});
  const stale = chunks.filter((c) => index[c.id]?.hash !== bodyHash(c.pageTitle + '\n' + c.text));
  if (stale.length) {
    log?.(`Embedding ${stale.length} page chunk(s) (model_2 translate)…`);
    const vecs = await embed(
      stale.map((c) => `${c.pageTitle}\n${c.text}`),
      log,
    );
    stale.forEach((c, i) => (index[c.id] = { hash: bodyHash(c.pageTitle + '\n' + c.text), vector: vecs[i] }));
    const live = new Set(chunks.map((c) => c.id));
    for (const k of Object.keys(index)) if (!live.has(k)) delete index[k];
    writeJson(INDEX, index);
  }
  return { chunks, vectors: chunks.map((c) => index[c.id].vector) };
}
