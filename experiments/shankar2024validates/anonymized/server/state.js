// Application state, named after the design's identifiers (see PLAN.md).
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.SESSION_FILE || path.resolve('data/session.json');

export function emptyState() {
  return {
    prompt: '', // r1
    outputs: [], // r2*
    grades: [], // r3*  {outputId, grade:'good'|'bad', note, at}
    criteriaSuggestions: [], // r4_1*  model suggestions awaiting human review
    criteria: [], // r4*  current version (r4_2, r4_3)
    criteriaVersion: 0, // r4_1, r4_2, r4_3 …
    criteriaHistory: [], // earlier versions of r4, kept for comparison/revert
    candidates: [], // r7* (kind 'code') and r10* (kind 'llm')
    results: {}, // r8 (code rows) and r11 (judge rows): {candidateId: {outputId: {pass, error?, reason?}}}
    threshold: 0.25, // r17
    selected: [], // r18*  [{candidateId, criterionId}]
    unmet: [], // criteria with no candidate under the threshold
    runScope: 'all', // r22
    runResults: {}, // r23
    resultsTable: null, // r24
    skipped: [],
  };
}

let state = load();

function load() {
  try { return { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return emptyState(); }
}

export function getState() { return state; }

export function setState(patch) {
  state = { ...state, ...patch };
  save();
  return state;
}

export function resetState() { state = emptyState(); save(); return state; }

function save() {
  if (process.env.NO_PERSIST) return;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
}

let nextId = Date.now();
export const newId = (prefix) => `${prefix}${(nextId++).toString(36)}`;

/** Record a new version of r4, keeping the previous one in history. */
export function commitCriteria(criteria, label) {
  const history = state.criteria.length || state.criteriaVersion
    ? [...state.criteriaHistory, { version: state.criteriaVersion, label: state.criteriaLabel || '', criteria: state.criteria, at: new Date().toISOString() }]
    : state.criteriaHistory;
  const ids = new Set(criteria.map((c) => c.id));
  // Candidates of removed criteria are dropped; candidates of edited criteria are marked stale.
  const candidates = state.candidates.filter((k) => ids.has(k.criterionId)).map((k) => {
    const c = criteria.find((x) => x.id === k.criterionId);
    return { ...k, stale: k.stale || c.description !== k.criterionDescription || c.implementation !== k.kind };
  });
  const keep = new Set(candidates.map((k) => k.id));
  const results = Object.fromEntries(Object.entries(state.results).filter(([k]) => keep.has(k)));
  return setState({
    criteria, criteriaVersion: state.criteriaVersion + 1, criteriaLabel: label, criteriaHistory: history.slice(-20),
    candidates, results, selected: state.selected.filter((s) => keep.has(s.candidateId)),
  });
}
