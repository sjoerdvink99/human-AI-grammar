// music_patterns_1*: the library of symbolic patterns (formal artifacts).
// Loaded once and carried forward unchanged through every process.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMsk } from './msk.js';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'patterns');

let cache = null;
export function loadPatterns() {
  if (cache) return cache;
  cache = readdirSync(DIR).filter((f) => f.endsWith('.msk')).sort().map((f) => {
    const source = readFileSync(join(DIR, f), 'utf8');
    const { meta, tracks } = parseMsk(source); // validate at load time
    return {
      id: f.replace(/\.msk$/, ''),
      source,
      meta,
      tracks: tracks.map((t) => ({ name: t.name, wave: t.wave })),
    };
  });
  return cache;
}

export function getPattern(id) {
  return loadPatterns().find((p) => p.id === id) || null;
}
