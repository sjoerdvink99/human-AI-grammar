// Processes 1, 2, 8, 9, 10, 11, 12: the induction loop and concept operations.
import { callModel } from './llm.js';
import { embed } from './embed.js';
import { cluster } from './cluster.js';
import { EXTRACT, SUMMARIZE, SYNTHESIZE, SCORE, MERGE, SPLIT } from './prompts.js';
import { docId, docText, docById, commitConcepts, assignLabels, log } from './state.js';

const DOCS_PER_CALL = 8;
const SCORE_DOCS_PER_CALL = 10;
const SCORE_LEVELS = [0, 0.25, 0.5, 0.75, 1];

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Verbatim-substring check (case/whitespace/punctuation-insensitive). */
export function isQuoteOf(quote, text) {
  const q = norm(quote);
  return q.length > 0 && norm(text).includes(q);
}
function shuffle(arr, seed = 42) {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- validators (enforce the representations' constraints where they are produced) ----------
const itemsOf = (v) => {
  if (!v || !Array.isArray(v.items)) throw new Error('expected {"items":[...]}');
  return v.items;
};
export function validateConcept(c) {
  const name = String(c?.name ?? '').trim();
  let prompt = String(c?.prompt ?? '').trim();
  if (!name || !prompt) throw new Error('concept needs name and prompt');
  if (!prompt.endsWith('?')) prompt += '?';
  return { name: name.slice(0, 80), prompt: prompt.slice(0, 400), exampleIds: (c.exampleIds || []).map(String).slice(0, 3) };
}
function snapScore(x) {
  const n = Math.max(0, Math.min(1, Number(x) || 0));
  return SCORE_LEVELS.reduce((best, l) => (Math.abs(l - n) < Math.abs(best - n) ? l : best), 0);
}

// ---------- Process 1: tool_1 select ----------
/** r1 + r2 -> r3* (batch texts) + r4_1* (current concepts) */
export function selectBatch(state) {
  const rows = shuffle(state.dataset.rows).slice(0, state.config.batchSize);
  return { batch: rows.map((r) => ({ id: docId(state, r), text: docText(state, r) })), concepts: state.concepts };
}

// ---------- Process 2 steps ----------
/** model_1 extract: r3 -> r5 */
export async function extractQuotes(state, batch) {
  const results = await Promise.all(chunk(batch, DOCS_PER_CALL).map((docs) => callModel({
    role: 'model_1',
    system: EXTRACT.system,
    prompt: EXTRACT.build({ seed: state.config.seed, docs }),
    validate: (v) => itemsOf(v).map((it) => {
      const doc = docs.find((d) => d.id === String(it.id));
      if (!doc) return null;
      const quotes = (it.quotes || []).map(String).filter((q) => isQuoteOf(q, doc.text)).slice(0, 3);
      return { id: doc.id, quotes };
    }).filter(Boolean),
  }).catch((e) => { log(state, `extraction failed for one batch: ${e.message}`); return []; })));
  const extracts = {};
  for (const it of results.flat()) extracts[it.id] = it.quotes;
  return extracts;
}

/** model_1 generate~: r5 -> r6 */
export async function summarize(state, extracts) {
  const items = Object.entries(extracts).filter(([, q]) => q.length).map(([id, quotes]) => ({ id, quotes }));
  const results = await Promise.all(chunk(items, DOCS_PER_CALL).map((group) => callModel({
    role: 'model_1',
    system: SUMMARIZE.system,
    prompt: SUMMARIZE.build({ seed: state.config.seed, items: group }),
    validate: (v) => itemsOf(v)
      .filter((it) => group.some((g) => g.id === String(it.id)))
      .map((it) => ({ id: String(it.id), bullets: (it.bullets || []).map(String).filter(Boolean).slice(0, 3) })),
  }).catch((e) => { log(state, `summarization failed for one batch: ${e.message}`); return []; })));
  return results.flat();
}

/** tool_1 compose: r6 -> r7 (flat bullet list) */
export function flattenBullets(summaries) {
  return summaries.flatMap((s) => s.bullets.map((text) => ({ docId: s.id, text })));
}

/** model_2 generate~: r7 + r9 -> r10 */
export async function synthesizeConcepts(state, bullets, clusterIds) {
  const groups = new Map();
  bullets.forEach((b, i) => {
    if (clusterIds[i] < 0) return;
    if (!groups.has(clusterIds[i])) groups.set(clusterIds[i], []);
    groups.get(clusterIds[i]).push(b);
  });
  // If clustering found no structure (tiny batch), treat everything as one cluster.
  if (groups.size === 0 && bullets.length) groups.set(0, bullets);
  const ordered = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, state.config.maxConceptsPerRound);
  const perCluster = ordered.length >= state.config.maxConceptsPerRound ? 1 : 2;
  const results = await Promise.all(ordered.map((group) => callModel({
    role: 'model_2',
    system: SYNTHESIZE.system,
    prompt: SYNTHESIZE.build({ seed: state.config.seed, bullets: group.slice(0, 40), maxConcepts: perCluster, existing: state.concepts }),
    validate: (v) => {
      if (!v || !Array.isArray(v.concepts)) throw new Error('expected {"concepts":[...]}');
      return v.concepts.slice(0, perCluster).map(validateConcept).map((c) => ({
        ...c,
        exampleIds: c.exampleIds.filter((id) => group.some((b) => b.docId === id)),
        examples: group.slice(0, 5).map((b) => b.text),
      }));
    },
  }).catch((e) => { log(state, `synthesis failed for one cluster: ${e.message}`); return []; })));
  return results.flat().slice(0, state.config.maxConceptsPerRound);
}

/** tool_1 compose: r4_1 + r10 -> r4_2 (append, dropping duplicates by name) */
export function mergeConcepts(state, existing, fresh, origin) {
  const seen = new Set(existing.map((c) => norm(c.name)));
  const out = [...existing];
  for (const c of fresh) {
    if (seen.has(norm(c.name))) continue;
    seen.add(norm(c.name));
    out.push({ id: `c${state.nextConceptId++}`, origin, ...c });
  }
  return out;
}

/** model_1 evaluate~: concept + r1 -> r11 (scores for every document). Existing scores are reused. */
export async function scoreConcept(state, concept, { force = false } = {}) {
  const have = state.scores[concept.id] || {};
  const docs = state.dataset.rows
    .map((r) => ({ id: docId(state, r), text: docText(state, r) }))
    .filter((d) => force || !have[d.id]);
  if (!docs.length) return have;
  const results = await Promise.all(chunk(docs, SCORE_DOCS_PER_CALL).map((group) => callModel({
    role: 'model_1',
    system: SCORE.system,
    prompt: SCORE.build({ concept, docs: group }),
    validate: (v) => itemsOf(v).map((it) => {
      const doc = group.find((d) => d.id === String(it.id));
      if (!doc) return null;
      const highlight = it.highlight && isQuoteOf(it.highlight, doc.text) ? String(it.highlight) : '';
      return { id: doc.id, score: snapScore(it.score), rationale: String(it.rationale || '').slice(0, 300), highlight };
    }).filter(Boolean),
  }).catch((e) => { log(state, `scoring batch failed for "${concept.name}": ${e.message}`); return []; })));
  const scores = force ? {} : { ...have };
  for (const it of results.flat()) scores[it.id] = { score: it.score, rationale: it.rationale, highlight: it.highlight };
  state.scores[concept.id] = scores;
  return scores;
}

export async function scoreAll(state, concepts) {
  let done = 0;
  await Promise.all(concepts.map(async (c) => {
    await scoreConcept(state, c);
    log(state, `scored ${++done}/${concepts.length} concepts`);
  }));
}

/** tool_1 select (loop back): docs not covered by any concept -> next r3 batch. */
export function selectOutliers(state) {
  const covered = new Set();
  for (const lab of Object.values(state.labels)) for (const [d, v] of Object.entries(lab)) if (v) covered.add(d);
  const rows = state.dataset.rows.filter((r) => !covered.has(docId(state, r)));
  return {
    batch: rows.slice(0, state.config.batchSize).map((r) => ({ id: docId(state, r), text: docText(state, r) })),
    concepts: state.concepts,
    uncovered: rows.length,
  };
}

// ---------- Processes 1 + 2: full induction run with loop ----------
export async function runInduction(state) {
  log(state, 'P1 tool_1 select: sampling batch');
  let { batch } = selectBatch(state);
  for (let round = 1; round <= state.config.rounds; round++) {
    const info = { round, batchSize: batch.length };
    state.job.stage = `round ${round}: extract`;
    log(state, `round ${round}: model_1 extract on ${batch.length} docs`);
    const extracts = await extractQuotes(state, batch);
    if (!Object.keys(extracts).length) throw new Error('extraction returned nothing; check that the Claude CLI works (see activity log)');
    Object.assign(state.extracts, extracts);

    state.job.stage = `round ${round}: summarize`;
    log(state, `round ${round}: model_1 generate summaries`);
    const summaries = await summarize(state, extracts);
    const bullets = flattenBullets(summaries);
    info.bullets = bullets.length;

    state.job.stage = `round ${round}: cluster`;
    log(state, `round ${round}: model_3 embed + tool_2 cluster ${bullets.length} bullets`);
    const vectors = await embed(bullets.map((b) => b.text));
    const clusterIds = cluster(vectors, { maxClusters: state.config.maxConceptsPerRound * 2 });
    info.clusters = new Set(clusterIds.filter((c) => c >= 0)).size;

    state.job.stage = `round ${round}: synthesize`;
    log(state, `round ${round}: model_2 synthesize concepts from ${info.clusters} clusters`);
    const fresh = await synthesizeConcepts(state, bullets, clusterIds);
    const merged = mergeConcepts(state, state.concepts, fresh, `induced (round ${round})`);
    info.newConcepts = merged.length - state.concepts.length;
    commitConcepts(state, merged, `induction round ${round}`);

    state.job.stage = `round ${round}: score`;
    log(state, `round ${round}: model_1 evaluate ${merged.length} concepts x ${state.dataset.rows.length} docs`);
    await scoreAll(state, merged);
    assignLabels(state);

    const next = selectOutliers(state);
    info.uncovered = next.uncovered;
    state.rounds.push(info);
    log(state, `round ${round} done: ${info.newConcepts} new concepts, ${next.uncovered} docs uncovered`);
    if (!next.batch.length || info.newConcepts === 0) break;
    batch = next.batch;
  }
}

// ---------- Process 8: author a new concept ----------
export async function addConcept(state, r30) {
  const c = validateConcept(r30);
  const merged = mergeConcepts(state, state.concepts, [c], 'authored');
  if (merged.length === state.concepts.length) throw new Error('a concept with that name already exists');
  const concept = merged[merged.length - 1];
  log(state, `P8 model_1 evaluate new concept "${concept.name}"`);
  await scoreConcept(state, concept);
  commitConcepts(state, merged, `added "${concept.name}"`);
  assignLabels(state);
  return concept;
}

// ---------- Process 9: edit an existing concept and re-score ----------
export async function editConcept(state, id, r35edit) {
  const old = state.concepts.find((c) => c.id === id);
  if (!old) throw new Error('unknown concept');
  const v = validateConcept({ ...old, ...r35edit });
  const updated = { ...old, name: v.name, prompt: v.prompt, origin: old.origin.includes('edited') ? old.origin : `${old.origin}, edited` };
  log(state, `P9 model_1 evaluate edited concept "${updated.name}"`);
  const promptChanged = updated.prompt !== old.prompt || updated.name !== old.name;
  await scoreConcept(state, updated, { force: promptChanged });
  commitConcepts(state, state.concepts.map((c) => (c.id === id ? updated : c)), `edited "${updated.name}"`);
  assignLabels(state);
  return updated;
}

// ---------- Process 10: merge suggestion ----------
export async function suggestMerge(state, ids) {
  const concepts = state.concepts.filter((c) => ids.includes(c.id));
  if (concepts.length < 2) throw new Error('select at least two concepts');
  const r41 = await callModel({ role: 'model_4', system: MERGE.system, prompt: MERGE.build({ concepts }), validate: validateConcept });
  return { ...r41, sourceIds: ids };
}

// ---------- Process 11: split suggestion ----------
export async function suggestSplit(state, id) {
  const concept = state.concepts.find((c) => c.id === id);
  if (!concept) throw new Error('unknown concept');
  return callModel({
    role: 'model_4',
    system: SPLIT.system,
    prompt: SPLIT.build({ concept, examples: concept.examples }),
    validate: (v) => {
      if (!v || !Array.isArray(v.concepts) || v.concepts.length < 2) throw new Error('expected 2+ sub-concepts');
      return v.concepts.slice(0, 4).map(validateConcept).map((c) => ({ ...c, sourceId: id }));
    },
  });
}

// ---------- Process 12: change threshold, reassign labels ----------
export function setThreshold(state, threshold) {
  const t = Number(threshold);
  if (!(t >= 0 && t <= 1)) throw new Error('threshold must be within [0,1]');
  state.config = { ...state.config, threshold: t };
  state.configVersion += 1;
  return assignLabels(state);
}

// ---------- Processes 6 & 7: drill-down extraction (tool_3 extract) ----------
export function conceptDetail(state, id) {
  const concept = state.concepts.find((c) => c.id === id); // r22
  if (!concept) throw new Error('unknown concept');
  const rows = state.dataset.rows.map((r) => {
    const d = docId(state, r);
    const s = state.scores[id]?.[d];
    return { id: d, text: docText(state, r), score: s?.score ?? null, rationale: s?.rationale || '', highlight: s?.highlight || '', quotes: state.extracts[d] || [] };
  });
  const lab = state.labels[id] || {};
  return {
    concept,
    matches: rows.filter((r) => lab[r.id]).sort((a, b) => b.score - a.score),        // r23
    nonMatches: rows.filter((r) => !lab[r.id]).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), // r24
  };
}

export function sliceDetail(state, sliceId) {
  const slice = state.slices.find((s) => s.id === sliceId); // r26
  if (!slice) throw new Error('unknown slice');
  const docs = slice.docIds.map((d) => docById(state, d)).filter(Boolean); // r27
  return {
    slice: { id: slice.id, name: slice.name, size: slice.docIds.length },
    concepts: state.concepts.map((c) => ({ id: c.id, name: c.name })),
    rows: docs.map((r) => {
      const d = docId(state, r);
      return { id: d, text: docText(state, r), meta: r, scores: state.concepts.map((c) => state.scores[c.id]?.[d]?.score ?? null) }; // r28
    }),
  };
}
