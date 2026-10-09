import fs from 'node:fs';
import path from 'node:path';
import type { AppState } from '../shared/types.ts';

const FILE = process.env.STORE_FILE || path.resolve('data/store.json');

export function emptyState(): AppState {
  return {
    rubric: null,
    essays: [],
    materials: [],
    considerations: [],
    evidenceSpans: [],
    mapping: { status: 'idle', done: 0, total: 0 },
    baselineEssayId: null,
    similarityScores: [],
    comparisons: [],
    scores: {},
    recordedFeedback: [],
  };
}

let state: AppState = load();

function load(): AppState {
  try {
    const s = { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } as AppState;
    // An interrupted mapping run cannot resume after restart.
    if (s.mapping.status === 'decomposing' || s.mapping.status === 'extracting') {
      s.mapping = { ...s.mapping, status: 'error', error: 'Server restarted during mapping — run it again.' };
    }
    return s;
  } catch {
    return emptyState();
  }
}

export function getState(): AppState {
  return state;
}

export function update(fn: (s: AppState) => void): AppState {
  fn(state);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
  return state;
}

export function reset() {
  state = emptyState();
  update(() => {});
}
