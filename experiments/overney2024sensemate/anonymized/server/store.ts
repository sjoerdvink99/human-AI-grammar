import fs from 'node:fs';
import path from 'node:path';
import type { Store, Suggestion } from '../shared/types.ts';
import { seedCodebook, seedDocuments } from '../data/seed.ts';

const FILE = process.env.STORE_FILE ?? path.resolve('data/store.json');

function fresh(): Store {
  return {
    documents: seedDocuments,
    codebook: seedCodebook,
    documentCodes: {},
    salience: {},
    suggestions: {},
    verdicts: {},
    appliedCodes: {},
    passageVerdicts: {},
    excerpts: [],
    segments: [],
  };
}

export const store: Store = fs.existsSync(FILE) ? { ...fresh(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } : fresh();

export function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(store, null, 2));
}

export function findSuggestion(id: string): Suggestion | undefined {
  for (const list of Object.values(store.suggestions)) {
    const s = list.find((x) => x.id === id);
    if (s) return s;
  }
}
