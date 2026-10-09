// [model …]~ steps. One function per model operation in the design, each with
// a typed output schema and validation of the generative output.
import { callModel } from './model.mjs';
import * as C from './compose.mjs';

const listSchema = (key, n) => ({
  type: 'object',
  properties: { [key]: { type: 'array', items: { type: 'string' }, minItems: n, maxItems: n } },
  required: [key],
  additionalProperties: false,
});
const textSchema = (key) => ({
  type: 'object',
  properties: { [key]: { type: 'string' } },
  required: [key],
  additionalProperties: false,
});

export function cleanText(s) {
  if (typeof s !== 'string') return '';
  let t = s.trim();
  // strip a single pair of wrapping quotes the model may add
  const m = t.match(/^["“'](.*)["”']$/s);
  if (m && !/["“”]/.test(m[1])) t = m[1].trim();
  return t;
}

export function validateList(raw, { exclude = '' } = {}) {
  if (!Array.isArray(raw)) throw new Error('Model did not return a list');
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const t = cleanText(item);
    const key = t.toLowerCase();
    if (!t || seen.has(key) || key === exclude.trim().toLowerCase()) continue;
    seen.add(key);
    out.push(t);
  }
  if (!out.length) throw new Error('Model returned no usable candidates — try again');
  return out;
}

function validateText(raw) {
  const t = cleanText(raw);
  if (!t) throw new Error('Model returned empty text — try again');
  return t;
}

const N = 3;

// Process 1: seed_prompt_1 -> [model generate]~ -> opening_1
export async function generateOpening({ writing_prompt }) {
  const seed_prompt = C.composeSeedPrompt(writing_prompt);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: seed_prompt, schema: textSchema('opening') });
  return { seed_prompt, opening: validateText(r.opening) };
}

// Process 2: continuation_prompt_1 -> [model generate]~ -> continuations_1*
export async function generateContinuations({ story, cursor }) {
  const continuation_prompt = C.composeContinuationPrompt(story, cursor, N);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: continuation_prompt, schema: listSchema('continuations', N) });
  return { continuation_prompt, continuations: validateList(r.continuations) };
}

// Process 3: replacement_prompt_1 -> [model modify]~ -> alternatives_1*
export async function generateAlternatives({ story, span }) {
  const replacement_prompt = C.composeReplacementPrompt(story, span, N);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: replacement_prompt, schema: listSchema('alternatives', N) });
  return { replacement_prompt, alternatives: validateList(r.alternatives, { exclude: story.slice(span.start, span.end) }) };
}

// Process 5: elaboration_prompt_1 -> [model expand]~ -> elaborations_1*
export async function generateElaborations({ story, span }) {
  const elaboration_prompt = C.composeElaborationPrompt(story, span, N);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: elaboration_prompt, schema: listSchema('elaborations', N) });
  return { elaboration_prompt, elaborations: validateList(r.elaborations, { exclude: story.slice(span.start, span.end) }) };
}

// Process 6: rewrite_prompt_1 -> [model modify]~ -> rewrites_1*
export async function generateRewrites({ story, span, style_request }) {
  const rewrite_prompt = C.composeRewritePrompt(story, span, style_request, N);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: rewrite_prompt, schema: listSchema('rewrites', N) });
  return { rewrite_prompt, rewrites: validateList(r.rewrites, { exclude: story.slice(span.start, span.end) }) };
}

// Process 7: custom_prompt_1 -> [model generate]~ -> custom_output_1
export async function generateCustom({ story, custom_request }) {
  const custom_prompt = C.composeCustomPrompt(story, custom_request);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: custom_prompt, schema: textSchema('output') });
  return { custom_prompt, custom_output: validateText(r.output) };
}

// Process 8a: meta_prompt_1 -> [model generate]~ -> suggested_requests_1*
export async function generateSuggestedRequests({ story }) {
  if (!story?.trim()) throw new Error('Write something first');
  const meta_prompt = C.composeMetaPrompt(story, 4);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: meta_prompt, schema: listSchema('requests', 4) });
  return { meta_prompt, suggested_requests: validateList(r.requests) };
}

// Process 8b: followup_prompt_1 -> [model generate]~ -> followup_output_1
export async function generateFollowup({ story, suggested_request }) {
  const followup_prompt = C.composeFollowupPrompt(story, suggested_request);
  const r = await callModel({ system: C.SYSTEM_PROMPT, prompt: followup_prompt, schema: textSchema('output') });
  return { followup_prompt, followup_output: validateText(r.output) };
}
