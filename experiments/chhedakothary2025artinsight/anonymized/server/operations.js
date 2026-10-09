// Model operations of the design. One prompt per operation, built only from the
// representations in the state that precedes it.

export const TOPICS = { // r8 topic_request: instruction categorical
  people: 'People and their appearance, expressions, clothing',
  setting: 'The setting, place and background',
  action: 'What is happening, actions and interactions',
  text: 'Any text, signs, labels or numbers visible',
  colors_mood: 'Colors, lighting and overall mood',
  missing: 'Anything important the description is missing',
};

export const REVISION_MODES = { // r11 revision_mode: selection categorical
  add: 'Add the new information from the voice note; keep everything else as it is.',
  correct: 'Treat the voice note as authoritative: fix anything in the descriptions or details that it contradicts, and add what it mentions.',
  rewrite_voice: 'Rewrite the descriptions and details so they follow the voice note\'s emphasis, framing and wording, while staying faithful to the image.',
};

export const LIMITS = { title: 80, short: 300, long: 3000, detail: 240, minDetails: 3, maxDetails: 12 };

const DESCRIPTION_PROPS = {
  short_description: { type: 'string', description: `alt-text length, at most ${LIMITS.short} characters` },
  long_description: { type: 'string', description: 'detailed description, 1-4 paragraphs' },
  details: { type: 'array', items: { type: 'string' }, minItems: LIMITS.minDetails, maxItems: LIMITS.maxDetails,
    description: 'key visual details, one short sentence each' },
};

export const GENERATE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string', description: `at most ${LIMITS.title} characters` }, ...DESCRIPTION_PROPS },
  required: ['title', 'short_description', 'long_description', 'details'],
  additionalProperties: false,
};

export const REVISE_SCHEMA = {
  type: 'object',
  properties: { ...DESCRIPTION_PROPS },
  required: ['short_description', 'long_description', 'details'],
  additionalProperties: false,
};

const SYSTEM = 'You write accurate, concrete image descriptions for people who cannot see the image. '
  + 'Describe only what is visible or what a human describer reports; never invent. '
  + 'Respond only with the requested JSON.';

const clean = (s) => String(s ?? '').replace(/\s+\n/g, '\n').trim();

/** Validate and normalise a set of descriptions; throws on unusable output. */
export function validateDescriptions(out, { withTitle }) {
  if (!out || typeof out !== 'object') throw new Error('Model output is not an object');
  const res = {};
  if (withTitle) {
    res.title = clean(out.title);
    if (!res.title) throw new Error('Model output has an empty title');
    if (res.title.length > LIMITS.title) res.title = res.title.slice(0, LIMITS.title - 1).trimEnd() + '…';
  }
  res.short_description = clean(out.short_description);
  res.long_description = clean(out.long_description);
  if (!res.short_description) throw new Error('Model output has an empty short description');
  if (res.short_description.length > LIMITS.short) throw new Error('Short description is too long');
  if (!res.long_description) throw new Error('Model output has an empty detailed description');
  if (res.long_description.length > LIMITS.long) throw new Error('Detailed description is too long');
  if (!Array.isArray(out.details)) throw new Error('Details are not a list');
  res.details = out.details.map(clean).filter(Boolean).map((d) => d.slice(0, LIMITS.detail));
  if (res.details.length < LIMITS.minDetails) throw new Error('Too few key details');
  res.details = res.details.slice(0, LIMITS.maxDetails);
  return res;
}

async function withRetry(fn, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last;
}

/** P1 [model generate]~ : r1 image + r2 instruction -> r3 title, r4 short, r5 long, r6* details */
export function buildGeneratePrompt({ instruction }) {
  return `Describe the image for this purpose and audience, given by the person who uploaded it:\n"""${instruction}"""\n\n`
    + 'Produce: a short title; a short description suitable as alt text; a detailed description; '
    + `and ${LIMITS.minDetails}-${LIMITS.maxDetails} key visual details as separate short sentences.`;
}

export async function generateDescriptions({ imagePath, instruction }, callModel) {
  const prompt = buildGeneratePrompt({ instruction });
  return withRetry(async () => validateDescriptions(
    await callModel({ system: SYSTEM, prompt, schema: GENERATE_SCHEMA, imagePath }), { withTitle: true }));
}

/** P4 [model modify]~ : r1,r2,r4,r5,r6*,r10,r11 -> r4_2, r5_2, r6_2 */
export function buildRevisePrompt({ instruction, short_description, long_description, details, transcript, mode }) {
  return `Purpose and audience given by the person who uploaded the image:\n"""${instruction}"""\n\n`
    + `Current short description:\n"""${short_description}"""\n\n`
    + `Current detailed description:\n"""${long_description}"""\n\n`
    + `Current key details:\n${details.map((d) => `- ${d}`).join('\n')}\n\n`
    + `A human describer looked at the image and recorded this voice note (transcribed automatically, may contain recognition errors):\n"""${transcript}"""\n\n`
    + `How to use the voice note: ${REVISION_MODES[mode]}\n\n`
    + 'Return the revised short description, detailed description and key details.';
}

export async function reviseDescriptions(input, callModel) {
  if (!REVISION_MODES[input.mode]) throw new Error('Unknown revision mode');
  if (!clean(input.transcript)) throw new Error('Transcript is empty');
  const prompt = buildRevisePrompt(input);
  return withRetry(async () => validateDescriptions(
    await callModel({ system: SYSTEM, prompt, schema: REVISE_SCHEMA, imagePath: input.imagePath }), { withTitle: false }));
}
