// Process 7 — revise the codebook: human modify → tool_1 assign (propagate annotations)
// → tool_1 generate → tool_1 select → model_1 train → model_1 assign.
import { matchesText, makeMatchContext } from './tools/match.js';
import { trainRound } from './pipeline.js';
import { newId, PALETTE } from './state.js';

function snapshot(state) {
  state.codebookVersions.push({ version: state.codebook.version, at: new Date().toISOString(), codes: structuredClone(state.codebook.codes) });
  state.codebook.version += 1;
}

function dedupeAnnotations(list) {
  // positive wins over negative for the same (review, code)
  const m = new Map();
  for (const a of list) {
    const k = `${a.reviewId}|${a.codeId}`;
    const prev = m.get(k);
    if (!prev || (a.label > 0 && prev.label < 0)) m.set(k, a);
  }
  return [...m.values()];
}

/**
 * @param {object} op
 *   {op:'rename', codeId, name, description}
 *   {op:'merge', sourceId, targetId}
 *   {op:'delete', codeId}
 *   {op:'split', codeId, newName, newDescription, movedKeys:string[]}
 */
export function reviseCodebook(state, op) {
  const codes = state.codebook.codes;
  const find = (id) => codes.find((c) => c.id === id);
  snapshot(state);
  let reassigned = []; // reassigned_patterns: {key, fromCodeId, toCodeId}
  let affected = null;

  if (op.op === 'rename') {
    const c = find(op.codeId);
    if (!c) throw new Error('unknown code');
    if (op.name) c.name = op.name.trim();
    if (op.description !== undefined) c.description = op.description;
    // annotations reference codes by id, so a rename propagates without changes; no retraining needed
    return { reassigned };
  }

  if (op.op === 'merge') {
    const src = find(op.sourceId), dst = find(op.targetId);
    if (!src || !dst || src === dst) throw new Error('pick two different codes');
    reassigned = (state.model.prediction[src.id] || []).map((p) => ({ key: p.key, fromCodeId: src.id, toCodeId: dst.id }));
    // tool_1 assign: annotations of the source code now belong to the target code
    state.annotations = dedupeAnnotations(state.annotations.map((a) => (a.codeId === src.id ? { ...a, codeId: dst.id } : a)));
    state.spanConstraints = state.spanConstraints.map((s) => (s.codeId === src.id ? { ...s, codeId: dst.id } : s));
    state.curation.pins = state.curation.pins.filter((p) => p.codeId !== src.id);
    state.curation.removed = state.curation.removed.map((p) => (p.codeId === src.id ? { ...p, codeId: dst.id } : p));
    state.codebook.codes = codes.filter((c) => c !== src);
    dropModel(state, src.id);
    affected = [dst.id];
  } else if (op.op === 'delete') {
    const c = find(op.codeId);
    if (!c) throw new Error('unknown code');
    state.annotations = state.annotations.filter((a) => a.codeId !== c.id);
    state.spanConstraints = state.spanConstraints.filter((s) => s.codeId !== c.id);
    state.curation.pins = state.curation.pins.filter((p) => p.codeId !== c.id);
    state.curation.removed = state.curation.removed.filter((p) => p.codeId !== c.id);
    state.codebook.codes = codes.filter((x) => x !== c);
    dropModel(state, c.id);
    affected = null; // negatives of other codes change too
  } else if (op.op === 'split') {
    const src = find(op.codeId);
    if (!src) throw new Error('unknown code');
    const moved = new Set(op.movedKeys || []);
    const newCode = { id: newId(state, 'c'), name: (op.newName || `${src.name} (split)`).trim(), description: op.newDescription || '', color: PALETTE[state.nextId % PALETTE.length] };
    state.codebook.codes.push(newCode);
    const allPats = state.model.prediction[src.id] || [];
    const movedPats = allPats.filter((p) => moved.has(p.key));
    const keptPats = allPats.filter((p) => !moved.has(p.key));
    reassigned = movedPats.map((p) => ({ key: p.key, fromCodeId: src.id, toCodeId: newCode.id }));
    // tool_1 assign: positive annotations follow the patterns they match; negatives apply to both halves
    const ctx = makeMatchContext(state.softMatch);
    const text = new Map(state.reviews.map((r) => [r.id, r.text]));
    const next = [];
    for (const a of state.annotations) {
      if (a.codeId !== src.id) { next.push(a); continue; }
      if (a.label < 0) { next.push(a, { ...a, codeId: newCode.id }); continue; }
      const t = text.get(a.reviewId) || '';
      const hitMoved = movedPats.some((p) => matchesText(p.elements, t, ctx));
      const hitKept = keptPats.some((p) => matchesText(p.elements, t, ctx));
      if (hitMoved) next.push({ ...a, codeId: newCode.id });
      if (!hitMoved || hitKept) next.push(a);
    }
    state.annotations = dedupeAnnotations(next);
    // the moved patterns are pinned to the new code and kept out of the old one
    state.curation.pins = state.curation.pins.filter((p) => !(p.codeId === src.id && moved.has(p.key)));
    for (const k of moved) {
      state.curation.pins.push({ codeId: newCode.id, key: k });
      state.curation.removed.push({ codeId: src.id, key: k });
    }
    affected = [src.id, newCode.id];
  } else {
    throw new Error(`unknown op ${op.op}`);
  }

  // pins for reassigned patterns of a merge so the target keeps them
  if (op.op === 'merge') for (const r of reassigned) if (!state.curation.pins.some((p) => p.codeId === r.toCodeId && p.key === r.key)) state.curation.pins.push({ codeId: r.toCodeId, key: r.key });

  // tool_1 generate + select, model_1 train + assign for the revised themes
  trainRound(state, `codebook:${op.op}`, affected);
  return { reassigned };
}

function dropModel(state, codeId) {
  for (const k of ['candidates', 'prediction', 'weights', 'probs']) delete state.model[k][codeId];
}
