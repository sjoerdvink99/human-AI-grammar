// Fills the prompt database (r9) with images by running model_2 generate on every record that has none.
// Usage: npm run seed [-- --limit 10 --concurrency 4]
import { readFileSync, writeFileSync } from 'node:fs';
import { generateImage } from '../server/models.js';
import { splitKeywords } from '../src/lib/prompt.js';
import type { PromptRecord } from '../server/tools.js';

const file = new URL('../data/prompts.json', import.meta.url);
const db: { records: PromptRecord[] } = JSON.parse(readFileSync(file, 'utf8'));
const arg = (name: string, d: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const limit = arg('limit', Infinity);
const concurrency = arg('concurrency', 4);

const todo = db.records.filter((r) => !r.svg).slice(0, limit);
console.log(`generating ${todo.length} images with concurrency ${concurrency}`);
let done = 0;

async function worker() {
  while (todo.length) {
    const r = todo.shift()!;
    try {
      const { svg } = await generateImage(splitKeywords(r.prompt).map((text) => ({ text, weight: 1 })), 7);
      r.svg = svg;
      writeFileSync(file, JSON.stringify(db, null, 1));
      console.log(`[${++done}] ${r.id} ok`);
    } catch (e) {
      console.log(`[${++done}] ${r.id} failed: ${(e as Error).message}`);
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
