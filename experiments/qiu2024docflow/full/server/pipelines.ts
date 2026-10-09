// process 9 / 10: saved_pipeline storage
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SavedPipeline } from '../shared/types.js';

const DIR = path.resolve('data/pipelines');
mkdirSync(DIR, { recursive: true });
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pipeline';

export function validatePipeline(p: any): SavedPipeline {
  if (!p || p.version !== 1 || !Array.isArray(p.nodes) || !Array.isArray(p.edges)) throw new Error('not a saved pipeline (version 1)');
  for (const n of p.nodes) if (typeof n.id !== 'string' || typeof n.type !== 'string' || !n.position) throw new Error('invalid node');
  for (const e of p.edges) if (typeof e.source !== 'string' || typeof e.target !== 'string') throw new Error('invalid edge');
  return p as SavedPipeline;
}

export function savePipeline(p: SavedPipeline) {
  validatePipeline(p);
  const file = slug(p.name) + '.json';
  writeFileSync(path.join(DIR, file), JSON.stringify(p, null, 2));
  return file.replace('.json', '');
}

export function listPipelines() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const p = JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as SavedPipeline;
      return { id: f.replace('.json', ''), name: p.name, savedAt: p.savedAt, nodes: p.nodes.length };
    });
}

export function loadPipeline(id: string): SavedPipeline {
  const f = path.join(DIR, slug(id) + '.json');
  if (!existsSync(f)) throw new Error('pipeline not found');
  return validatePipeline(JSON.parse(readFileSync(f, 'utf8')));
}
