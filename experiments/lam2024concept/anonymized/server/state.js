// Application state, named after the design's identifiers.
import { makeSlices } from '../public/shared/matrix.js';

export const DEFAULT_CONFIG = {
  seed: '',               // optional focus for extraction/synthesis
  idColumn: 'id',
  textColumn: 'text',
  batchSize: 20,          // docs per induction round (tool_1 select)
  maxConceptsPerRound: 6, // cap on r10 per round
  rounds: 2,              // max loop iterations of P2
  threshold: 0.75,        // r13 = score >= threshold (P12)
};

export function createState() {
  return {
    dataset: { columns: [], rows: [] },       // r1
    config: { ...DEFAULT_CONFIG },             // r2 (versioned below)
    configVersion: 1,
    concepts: [],                              // r4 (current version)
    conceptsVersion: 0,
    conceptsHistory: [],                       // earlier r4 versions {version, reason, concepts}
    extracts: {},                              // r5: docId -> quotes[]
    scores: {},                                // r11: conceptId -> docId -> {score, rationale, highlight}
    labels: {},                                // r13: conceptId -> docId -> 0|1
    labelsVersion: 0,
    sliceSpec: {},                             // r17
    slices: [],                                // r14
    rounds: [],                                // per-round log of the P2 loop
    job: { running: false, stage: 'idle', detail: '', error: null, startedAt: null },
    log: [],
    nextConceptId: 1,
  };
}

export function docId(state, row) { return String(row[state.config.idColumn]); }
export function docText(state, row) { return String(row[state.config.textColumn] ?? ''); }
export function docById(state, id) { return state.dataset.rows.find((r) => docId(state, r) === String(id)); }

export function setDataset(state, { columns, rows }) {
  const fresh = createState();
  Object.assign(state, fresh, { log: state.log });
  // ensure an id column exists
  if (!columns.includes('id')) {
    rows.forEach((r, i) => { r.id = String(i + 1); });
    columns = ['id', ...columns];
  }
  const textColumn = columns.includes('text') ? 'text'
    : columns.find((c) => c !== 'id' && rows.some((r) => (r[c] || '').length > 40)) || columns[1] || columns[0];
  state.dataset = { columns, rows };
  state.config = { ...DEFAULT_CONFIG, idColumn: 'id', textColumn };
  state.slices = makeSlices(rows, {}, 'id');
}

/** Commit a new version of r4 and keep the previous one. */
export function commitConcepts(state, concepts, reason) {
  if (state.conceptsVersion > 0) {
    state.conceptsHistory.push({ version: state.conceptsVersion, reason: state.lastConceptReason, concepts: state.concepts });
  }
  state.concepts = concepts;
  state.conceptsVersion += 1;
  state.lastConceptReason = reason;
}

/** tool_1 translate: r11 -> r12 (doc x concept score table). */
export function scoreTable(state) {
  const conceptIds = state.concepts.map((c) => c.id);
  const docIds = state.dataset.rows.map((r) => docId(state, r));
  return {
    conceptIds,
    docIds,
    values: docIds.map((d) => conceptIds.map((c) => state.scores[c]?.[d]?.score ?? null)),
  };
}

/** tool_1 assign: r12 + r2.threshold -> r13 binary labels. */
export function assignLabels(state) {
  const t = Number(state.config.threshold);
  const labels = {};
  for (const c of state.concepts) {
    labels[c.id] = {};
    for (const [d, s] of Object.entries(state.scores[c.id] || {})) labels[c.id][d] = s.score >= t ? 1 : 0;
  }
  state.labels = labels;
  state.labelsVersion += 1;
  return labels;
}

export function log(state, msg) {
  state.log.push({ t: new Date().toISOString(), msg });
  if (state.log.length > 300) state.log.shift();
  state.job.detail = msg;
}
