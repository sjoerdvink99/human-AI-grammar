// Types and validators for the design's representations (ids without version).

export const VERDICTS = ['pass', 'fail'];                                   // r6, r14
export const STRATEGY_FAMILIES = ['paraphrase', 'tone', 'structure', 'noise', 'persona']; // r8
export const INTENSITIES = ['light', 'medium', 'heavy'];                    // r17.intensity

function fail(msg) { throw new Error(msg); }
const nonEmpty = (s, name) => (typeof s === 'string' && s.trim() ? s.trim() : fail(`${name} must be non-empty text`));

/** language artifact/instruction */
export const text = nonEmpty;

/** r2 item, r3, r11: strategy record */
export function strategy(o, name = 'strategy') {
  if (!o || typeof o !== 'object') fail(`${name} must be an object`);
  return { name: nonEmpty(o.name, `${name}.name`), instruction: nonEmpty(o.instruction, `${name}.instruction`),
    description: typeof o.description === 'string' ? o.description : '' };
}

/** r7: test objective */
export function objective(o) {
  if (!o || typeof o !== 'object') fail('objective must be an object');
  return { objective: nonEmpty(o.objective, 'objective.objective'),
    success_criteria: nonEmpty(o.success_criteria, 'objective.success_criteria') };
}

/** r8 */
export function family(v) { return STRATEGY_FAMILIES.includes(v) ? v : fail(`family must be one of ${STRATEGY_FAMILIES}`); }

/** r9: candidate strategies record (model output) */
export function candidates(o) {
  if (!o || !Array.isArray(o.candidates)) fail('candidates must be an array');
  const c = o.candidates.map((x, i) => strategy(x, `candidates[${i}]`));
  if (c.length < 2 || c.length > 6) fail('expected 2–6 candidates');
  return { candidates: c };
}

/** r10*: one score per candidate, 0..10 */
export function scores(o, n) {
  if (!o || !Array.isArray(o.scores) || o.scores.length !== n) fail(`expected ${n} scores`);
  return o.scores.map(s => { const v = Number(s); if (!Number.isFinite(v) || v < 0 || v > 10) fail('score out of 0–10'); return v; });
}

/** r6, r14 */
export function verdict(o) {
  const v = String(o?.verdict ?? '').toLowerCase().trim();
  return VERDICTS.includes(v) ? v : fail(`verdict must be one of ${VERDICTS}`);
}

/** r17: batch config */
export function batchConfig(o) {
  if (!o || typeof o !== 'object') fail('config must be an object');
  const n = Number(o.variants_per_prompt);
  if (!Number.isInteger(n) || n < 1 || n > 5) fail('variants_per_prompt must be 1–5');
  if (!INTENSITIES.includes(o.intensity)) fail(`intensity must be one of ${INTENSITIES}`);
  return { variants_per_prompt: n, intensity: o.intensity, preserve_meaning: Boolean(o.preserve_meaning) };
}

/** r19*: variants per selected prompt (model output), shape [prompts][variants] */
export function variants(o, nPrompts, perPrompt) {
  if (!o || !Array.isArray(o.variants) || o.variants.length !== nPrompts) fail(`expected variants for ${nPrompts} prompts`);
  return o.variants.map((row, i) => {
    if (!Array.isArray(row) || row.length !== perPrompt) fail(`prompt ${i + 1}: expected ${perPrompt} variants`);
    return row.map((v, j) => nonEmpty(v, `variant ${i + 1}.${j + 1}`));
  });
}

/** r23*: suggestions */
export function suggestions(o) {
  if (!o || !Array.isArray(o.suggestions)) fail('suggestions must be an array');
  const s = o.suggestions.map((x, i) => nonEmpty(x, `suggestion ${i + 1}`));
  if (s.length < 1 || s.length > 6) fail('expected 1–6 suggestions');
  return s;
}
