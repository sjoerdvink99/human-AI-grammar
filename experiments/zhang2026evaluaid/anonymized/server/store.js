// JSON-file persistence for shared state: r1, r2*, r3*, r4*, r15*, r16*, r25*.
import fs from 'node:fs';
import path from 'node:path';
import { seedRubric, seedDocuments, seedReviewBank } from './seed.js';

const FILE = process.env.STATE_FILE || path.resolve('data/state.json');

function fresh() {
  return {
    rubric: seedRubric,          // r1
    documents: seedDocuments,    // r2*
    aspects: [],                 // r3*
    evidence: [],                // r4*
    scores: {},                  // r15* keyed by docId -> {criterionId: number}
    reviewBank: seedReviewBank,  // r16*
    finalReviews: [],            // r25*
  };
}

let state;
export function load() {
  if (state) return state;
  try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch { state = fresh(); save(); }
  return state;
}
export function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
}
export function reset() { state = fresh(); save(); return state; }

/** Validate r1: a record with a title and criteria, each with a numeric scale. */
export function validateRubric(r) {
  if (!r || typeof r.title !== 'string' || !Array.isArray(r.criteria) || !r.criteria.length) throw new Error('Rubric needs a title and at least one criterion');
  const ids = new Set();
  return {
    title: r.title.trim() || 'Rubric',
    criteria: r.criteria.map((c, i) => {
      const id = String(c.id || `c${i + 1}`);
      if (ids.has(id)) throw new Error(`Duplicate criterion id ${id}`);
      ids.add(id);
      const min = Number(c.scale?.min ?? 1), max = Number(c.scale?.max ?? 5);
      if (!c.name || !(max > min)) throw new Error(`Criterion ${id} needs a name and a valid scale`);
      return { id, name: String(c.name), description: String(c.description || ''), scale: { min, max } };
    }),
  };
}
