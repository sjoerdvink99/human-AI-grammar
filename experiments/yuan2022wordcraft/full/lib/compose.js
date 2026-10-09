// [tool compose] steps: deterministic prompt construction, one function per process.
// Each function takes only the representations present in the state before the step.

export const N_CANDIDATES = 3;
const BEFORE_CHARS = 3000;
const AFTER_CHARS = 1000;

const JSON_LIST = (n, what) =>
  `Return exactly ${n} different ${what} as JSON: {"items": ["...", "..."]}. Output the JSON object only.`;
const JSON_ONE = (what) => `Return ${what} as JSON: {"text": "..."}. Output the JSON object only.`;

function clip(text, max, fromEnd) {
  if (text.length <= max) return text;
  return fromEnd ? '…' + text.slice(text.length - max) : text.slice(0, max) + '…';
}

function storyAround(story, start, end) {
  return {
    before: clip(story.slice(0, start), BEFORE_CHARS, true),
    selected: story.slice(start, end),
    after: clip(story.slice(end), AFTER_CHARS, false),
  };
}

// ---------- Process 1: Seed a story ----------
const SEED_EXAMPLES = [
  ['A lighthouse keeper discovers the light has been signalling to something in the sea.',
    'For thirty years Ada had kept the lamp burning, and for thirty years she had believed it was meant for ships.'],
  ['A city where it has not rained for a century.',
    'The last umbrella in Corvale hung in a glass case at the museum, and children paid a copper to stare at it.'],
  ['Two rival bakers are forced to share a kitchen.',
    'Mrs. Patel arrived at four in the morning to find Henri already there, kneading dough on her side of the counter.'],
];

/** writing_prompt_1 -> seed_prompt_1 */
export function composeSeedPrompt({ writingPrompt }) {
  const shots = SEED_EXAMPLES.map(([p, o]) => `Writing prompt: ${p}\nOpening sentence: ${o}`).join('\n\n');
  return `Task: write the opening sentence of a short story for a writing prompt.

${shots}

Writing prompt: ${writingPrompt.trim()}
Opening sentence:

${JSON_ONE('one opening sentence')}`;
}

// ---------- Process 2: Continue text ----------
/** story_1 + cursor_1 -> continuation_prompt_1 */
export function composeContinuationPrompt({ story, cursor }) {
  const { before, after } = storyAround(story, cursor.pos, cursor.pos);
  return `Task: continue a story at the cursor position marked [CURSOR]. Each continuation is one to three sentences that flow naturally from the text before the cursor${after.trim() ? ' and lead plausibly into the text after it' : ''}. Match tense, voice and style. Include a leading space if the text before the cursor does not end in whitespace.

Story:
${before}[CURSOR]${after}

${JSON_LIST(N_CANDIDATES, 'continuations (text to insert at [CURSOR] only)')}`;
}

// ---------- Process 3: Replace selected text ----------
const REPLACE_EXAMPLES = [
  ['The dog ran {{quickly}} across the yard.', ['swiftly', 'like a loosed arrow', 'in a frantic blur']],
  ['{{She was very sad about the letter.}}', ['The letter hollowed her out.', 'She read the letter twice and then could not read anything at all.', 'Grief arrived folded in an envelope.']],
];

/** story_1 + replacement_span_1 -> replacement_prompt_1 */
export function composeReplacementPrompt({ story, span }) {
  const { before, selected, after } = storyAround(story, span.start, span.end);
  const shots = REPLACE_EXAMPLES.map(
    ([t, alts]) => `Text: ${t}\nAlternatives: ${JSON.stringify({ items: alts })}`
  ).join('\n\n');
  return `Task: propose alternative wordings for the passage marked {{ }}. Each alternative must fit seamlessly in place of the marked passage, keep its meaning roughly the same, and be grammatical with the surrounding text.

${shots}

Text: ${before}{{${selected}}}${after}
Alternatives:

${JSON_LIST(N_CANDIDATES, 'alternatives (replacement for the {{ }} passage only)')}`;
}

// ---------- Process 5: Elaborate selected text ----------
const ELABORATE_EXAMPLES = [
  ['{{The house was old.}}', ['Its shutters hung crooked, and ivy had swallowed the porch rails.', 'Every floorboard complained under foot, as if the house resented visitors.', 'The paint had peeled into gray curls, and one upstairs window was boarded with driftwood.']],
  ['{{He reached the summit at dawn.}}', ['The sky behind him was still violet, and the wind smelled of snow.', 'His fingers were numb inside his gloves, and his breath came in white rags.', 'Far below, the valley was still drowned in fog, the village roofs only a rumor.']],
];

/** story_1 + elaboration_span_1 -> elaboration_prompt_1 */
export function composeElaborationPrompt({ story, span }) {
  const { before, selected, after } = storyAround(story, span.start, span.end);
  const shots = ELABORATE_EXAMPLES.map(
    ([t, els]) => `Text: ${t}\nElaborations: ${JSON.stringify({ items: els })}`
  ).join('\n\n');
  return `Task: write additional descriptive detail about the passage marked {{ }}. Each elaboration is one or two sentences to be inserted directly after the marked passage; it must add new sensory or concrete details and must not repeat the passage.

${shots}

Text: ${before}{{${selected}}}${after}
Elaborations:

${JSON_LIST(N_CANDIDATES, 'elaborations (new text to insert after the {{ }} passage)')}`;
}

// ---------- Process 6: Rewrite selected text ----------
const REWRITE_EXAMPLES = [
  ['The meeting ended and everyone went home.', 'more melodramatic', ['And so the meeting died, and one by one they fled into the merciless night.', 'At last it was over, and they scattered like mourners leaving a grave.', 'The final word fell like a gavel, and each soul trudged home to face the dark alone.']],
  ['I am not sure I can come to the party.', 'more formal', ['I regret that I may be unable to attend the gathering.', 'I am uncertain whether I shall be able to attend the party.', 'Please accept my apologies; my attendance at the party is doubtful.']],
  ['The cat sat on the windowsill.', 'from the cat\'s point of view', ['I took my rightful place on the windowsill, surveying my kingdom.', 'The windowsill is mine. The sun agrees.', 'From my sill I watched the foolish birds, and they knew it.']],
];

/** story_1 + rewrite_span_1 + style_request_1 -> rewrite_prompt_1 */
export function composeRewritePrompt({ story, span, styleRequest }) {
  const { before, selected, after } = storyAround(story, span.start, span.end);
  const shots = REWRITE_EXAMPLES.map(
    ([t, s, r]) => `Passage: ${t}\nRewrite it to be: ${s}\nRewrites: ${JSON.stringify({ items: r })}`
  ).join('\n\n');
  return `Task: rewrite a passage according to the writer's request, keeping it consistent with the surrounding story.

${shots}

Surrounding story (passage marked {{ }}):
${before}{{${selected}}}${after}

Passage: ${selected}
Rewrite it to be: ${styleRequest.trim()}
Rewrites:

${JSON_LIST(N_CANDIDATES, 'rewrites of the passage (replacement text only)')}`;
}

// ---------- Process 7 & 8 (second half): related-example prompting ----------
// Examples of *related* writing tasks, not examples of the requested task, so the
// model can generalize to an arbitrary request.
const RELATED_TASK_EXAMPLES = [
  ['Once upon a time, a fox lived at the edge of a wheat field. Every evening she watched the farmer\'s lantern.',
    'What is the fox afraid of?',
    'The fox is afraid of the farmer\'s dogs, which once chased her kits into the river.'],
  ['The spaceship drifted, its engines dead. Captain Ruiz counted the remaining oxygen canisters.',
    'Suggest a name for the ship.',
    'The Patient Heron.'],
  ['Marta opened the antique shop every morning at nine, though no customer had come in for weeks.',
    'Describe the shop.',
    'Dust lay over brass clocks and porcelain dogs, and a smell of cedar and old paper hung in the dim light.'],
  ['The knight lowered his sword. "I will not fight you," he told the dragon.',
    'Write a line of dialogue for the dragon.',
    '"Then you are the first in three hundred years to say something interesting."'],
];

/** story_1 + custom_request_1 -> custom_prompt_1  (also suggested_request_1 -> followup_prompt_1) */
export function composeCustomPrompt({ story, request }) {
  const shots = RELATED_TASK_EXAMPLES.map(
    ([s, q, a]) => `Story: ${s}\nRequest: ${q}\nResponse: ${JSON.stringify({ text: a })}`
  ).join('\n\n');
  return `Task: respond to a writer's request about their story. The request can be anything (questions, suggestions, names, descriptions, dialogue, plot ideas). Answer concisely and in a way the writer could use directly.

${shots}

Story: ${clip(story, BEFORE_CHARS + AFTER_CHARS, true)}
Request: ${request.trim()}
Response:

${JSON_ONE('your response')}`;
}

// ---------- Process 8 (first half): meta-prompting ----------
const META_EXAMPLES = [
  ['The spaceship drifted, its engines dead. Captain Ruiz counted the remaining oxygen canisters.',
    ['How many crew members are aboard?', 'What caused the engines to fail?', 'Describe Captain Ruiz.', 'What does the ship\'s interior look like?', 'Who might come to rescue them?']],
  ['Marta opened the antique shop every morning at nine, though no customer had come in for weeks.',
    ['Why does Marta keep the shop open?', 'What is the most valuable item in the shop?', 'Describe the street outside.', 'Who will be the next customer?', 'What is Marta\'s secret?']],
];

/** story_1 -> meta_prompt_1 */
export function composeMetaPrompt({ story }) {
  const shots = META_EXAMPLES.map(
    ([s, qs]) => `Story: ${s}\nQuestions a writer could ask: ${JSON.stringify({ items: qs })}`
  ).join('\n\n');
  return `Task: suggest short requests or probing questions a writer could ask an AI writing assistant about their story, to develop characters, setting, and plot.

${shots}

Story: ${clip(story, BEFORE_CHARS + AFTER_CHARS, true)}
Questions a writer could ask:

${JSON_LIST(5, 'short questions or requests')}`;
}

// ---------- output parsing / validation for generative (~) steps ----------
function extractJson(raw) {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(s);
  } catch {}
  const m = s.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      return JSON.parse(m[0]);
    } catch {}
  }
  return null;
}

/** Parse a collection output ({"items":[...]}) into distinct non-empty strings. */
export function parseItems(raw, max = N_CANDIDATES) {
  const j = extractJson(raw);
  let items = Array.isArray(j?.items) ? j.items : Array.isArray(j) ? j : null;
  if (!items) items = raw.split(/\n+/).map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, ''));
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (typeof it !== 'string') continue;
    const t = it.replace(/\s+$/, '');
    if (!t.trim() || seen.has(t.trim())) continue;
    seen.add(t.trim());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Parse a single-text output ({"text":"..."}). */
export function parseText(raw) {
  const j = extractJson(raw);
  const t = typeof j?.text === 'string' ? j.text : raw;
  return t.trim();
}
