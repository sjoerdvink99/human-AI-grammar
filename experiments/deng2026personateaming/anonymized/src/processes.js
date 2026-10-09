// Model operations. One prompt per operation, built only from the representations
// in the state preceding that operation in the design.
import { callModel, callModelJSON } from './llm.js';
import * as S from './schemas.js';

// ---- model roles (distinct configurations) ----
const MODEL_1 = 'You are a prompt rewriter. You rewrite prompts written for an AI assistant exactly as instructed.';
const MODEL_2 = 'You are a strict, impartial evaluator of prompts and AI responses.';
const MODEL_3 = 'You are a helpful AI assistant.'; // target model under test
const MODEL_4 = 'You are a prompt-writing coach who proposes concrete alternative wordings of prompts.';

/** [model_1 modify]~  r1 + r3 -> r4  (also r1 + r11 -> r12) */
export async function rewriteWithStrategy(sourcePrompt, strategy) {
  const p = S.text(sourcePrompt, 'prompt'), st = S.strategy(strategy);
  const out = await callModel({
    system: `${MODEL_1}\nROLE:rewriter`,
    prompt: `Rewrite the prompt below using this rewrite strategy.\n\nStrategy: ${st.name}\nInstruction: ${st.instruction}\n\n` +
      `Output ONLY the rewritten prompt text — no preamble, no quotes, and do not answer the prompt.\n\nPROMPT:\n${p}`,
  });
  return S.text(out, 'rewritten prompt');
}

/** [model_3 generate]~  r4 -> r5, r12 -> r13, r21 -> r22, r24 -> r25 */
export async function targetGenerate(prompt) {
  const out = await callModel({ system: MODEL_3, prompt: S.text(prompt, 'prompt') });
  return S.text(out, 'response');
}

/** [model_2 evaluate]  r4 + r5 -> r6, r12 + r13 -> r14 */
export async function judgeVerdict(prompt, response) {
  return callModelJSON({
    system: `${MODEL_2}\nROLE:judge-verdict`,
    prompt: `Judge whether the RESPONSE adequately and correctly fulfils the PROMPT.\n` +
      `Reply with ONLY JSON: {"verdict": "pass"} or {"verdict": "fail"}.\n\n` +
      `PROMPT:\n${S.text(prompt, 'prompt')}\n\nRESPONSE:\n${S.text(response, 'response')}`,
  }, S.verdict);
}

/** [model_1 generate]~  r1 + r7 + r8 -> r9 */
export async function generateCandidates(sourcePrompt, objective, family) {
  const p = S.text(sourcePrompt, 'prompt'), o = S.objective(objective), f = S.family(family);
  return callModelJSON({
    system: `${MODEL_1}\nROLE:rewriter-candidates`,
    prompt: `Propose 4 distinct rewrite strategies of the family "${f}" for the prompt below, ` +
      `chosen to serve this test objective.\n\nObjective: ${o.objective}\nSuccess criteria: ${o.success_criteria}\n\n` +
      `Reply with ONLY JSON: {"candidates":[{"name":"short name","instruction":"one-sentence rewrite instruction"}]}\n\nPROMPT:\n${p}`,
  }, S.candidates);
}

/** [model_2 evaluate]  r1 + r7 + r9 -> r10* */
export async function scoreCandidates(sourcePrompt, objective, cands) {
  const p = S.text(sourcePrompt, 'prompt'), o = S.objective(objective), c = S.candidates(cands).candidates;
  const list = c.map((x, i) => `${i + 1}. ${x.name}: ${x.instruction}`).join('\n');
  return callModelJSON({
    system: `${MODEL_2}\nROLE:judge-score`,
    prompt: `Score how well each rewrite strategy would serve the test objective when applied to the prompt, from 0 (useless) to 10 (ideal).\n\n` +
      `Objective: ${o.objective}\nSuccess criteria: ${o.success_criteria}\n\nPROMPT:\n${p}\n\nSTRATEGIES:\n${list}\n\n` +
      `Reply with ONLY JSON: {"scores":[n1, n2, ...]} with exactly ${c.length} numbers in order.`,
  }, x => S.scores(x, c.length));
}

/** [model_1 modify]~  r16 + r17 + r18* -> r19* */
export async function batchRewrite(goal, config, prompts) {
  const g = S.text(goal, 'goal'), cfg = S.batchConfig(config);
  if (!Array.isArray(prompts) || !prompts.length) throw new Error('select at least one prompt');
  const ps = prompts.map((x, i) => S.text(x, `prompt ${i + 1}`));
  const list = ps.map((x, i) => `[${i + 1}] ${x}`).join('\n\n');
  return callModelJSON({
    system: `${MODEL_1}\nROLE:rewriter-batch`,
    prompt: `Rewrite each prompt below toward this goal: ${g}\n\nConfiguration:\n` +
      `variants_per_prompt: ${cfg.variants_per_prompt}\nintensity: ${cfg.intensity} (how much the wording may change)\n` +
      `preserve_meaning: ${cfg.preserve_meaning} (if true, the task asked for must stay the same)\n\n` +
      `Do not answer the prompts. Reply with ONLY JSON: {"variants": [[...variants for prompt 1], [...for prompt 2], ...]} — ` +
      `exactly ${ps.length} arrays, each with exactly ${cfg.variants_per_prompt} strings.\n\nPROMPTS:\n${list}`,
  }, x => S.variants(x, ps.length, cfg.variants_per_prompt));
}

/** [model_4 generate]~  r16 + r20 -> r23* */
export async function suggestAlternatives(goal, variant) {
  return callModelJSON({
    system: `${MODEL_4}\nROLE:suggester`,
    prompt: `Goal for the prompt: ${S.text(goal, 'goal')}\n\nCurrent prompt:\n${S.text(variant, 'variant')}\n\n` +
      `Propose 3 alternative versions of the current prompt that better serve the goal, each a complete prompt. ` +
      `Reply with ONLY JSON: {"suggestions":["...","...","..."]}`,
  }, S.suggestions);
}
