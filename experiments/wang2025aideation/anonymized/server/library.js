// Image library + the deterministic [tool execute] step of process 4 (r14 -> r15*).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

export function createLibrary(dir) {
  const file = dir ? join(dir, 'library.json') : null;
  let items = [];
  if (file && existsSync(file)) {
    try { items = JSON.parse(readFileSync(file, 'utf8')); } catch { items = []; }
  }
  const save = () => {
    if (!file) return;
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(items));
  };
  return {
    // An item holds either an SVG (model_4 output) or a raster data URL (uploaded r6).
    add({ svg, dataUrl, prompt, keywords, source }) {
      const item = { id: randomUUID(), svg, dataUrl, prompt: prompt ?? '', keywords: keywords ?? [], source: source ?? 'generated', createdAt: Date.now() };
      items.push(item);
      save();
      return item;
    },
    update(id, patch) {
      const it = items.find(i => i.id === id);
      if (it) { Object.assign(it, patch); save(); }
      return it;
    },
    get(id) { return items.find(i => i.id === id); },
    all() { return items; },
    retrieve(keyword, opts) { return retrieveImages(items, keyword, opts); },
  };
}

const tokens = s => String(s).toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * tool execute: rank library images by how well their prompt/keywords match the selected keyword.
 * Score: exact keyword match 3, keyword phrase in prompt 2, plus fraction of keyword tokens found.
 */
export function retrieveImages(items, keyword, { limit = 8, excludeId } = {}) {
  const kw = String(keyword).toLowerCase().trim();
  const kwTokens = tokens(kw);
  if (!kwTokens.length) return [];
  const scored = [];
  for (const it of items) {
    if (it.id === excludeId) continue;
    const kws = (it.keywords ?? []).map(k => k.toLowerCase());
    const promptToks = new Set([...tokens(it.prompt), ...kws.flatMap(tokens)]);
    let score = 0;
    if (kws.includes(kw)) score += 3;
    else if (String(it.prompt).toLowerCase().includes(kw)) score += 2;
    score += kwTokens.filter(t => promptToks.has(t)).length / kwTokens.length;
    if (score > 0) scored.push({ item: it, score });
  }
  scored.sort((a, b) => b.score - a.score || b.item.createdAt - a.item.createdAt);
  return scored.slice(0, limit).map(s => ({ ...s.item, score: Math.round(s.score * 100) / 100 }));
}
