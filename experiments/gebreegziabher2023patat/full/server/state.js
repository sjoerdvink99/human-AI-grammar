// Application state (single project), persisted as JSON.
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f', '#bab0ac'];

export function emptyState() {
  return {
    datasetName: null,
    reviews: [], // reviews: {id, text}[]
    codebook: { version: 1, codes: [] }, // codebook: {id, name, description, color}[]
    codebookVersions: [], // earlier codebook versions (process 7)
    annotations: [], // annotations: {reviewId, codeId, label: 1|-1, at}[]
    curation: { pins: [], removed: [] }, // process 3
    spanConstraints: [], // evidence spans (process 4)
    softMatch: {}, // anchor -> synonym list edited by the user (process 5)
    sinceTrain: 0,
    nextId: 1,
    model: {
      round: 0,
      trainedAt: null,
      trigger: null,
      candidates: {}, // codeId -> Pattern[]   candidate_patterns
      prediction: {}, // codeId -> Pattern[]   prediction_patterns
      weights: {}, // codeId -> {bias, w:{key:number}}  linear_weights
      probs: {}, // codeId -> {reviewId: number}  code_predictions
      history: [], // summaries of earlier rounds
    },
    lastEvidence: null, // {codeId, reviewId, polarity, candidates} candidate_patterns_2
  };
}

export function loadState() {
  try {
    return { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

export function newId(state, prefix) {
  return `${prefix}${state.nextId++}`;
}
