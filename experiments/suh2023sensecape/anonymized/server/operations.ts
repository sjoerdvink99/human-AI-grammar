/**
 * One function per model operation in the design. Each builds its prompt only from the
 * representations present in the state that precedes the model step.
 */
import { callModel } from './model.js';

const clean = (s: unknown, max = 4000) => String(s ?? '').trim().slice(0, max);

function contextBlock(context: string[] | undefined): string {
  const c = (context ?? []).map((t) => clean(t, 1500)).filter(Boolean);
  if (!c.length) return '';
  return `Context from the connected nodes it grew out of (oldest first):\n${c
    .map((t, i) => `${i + 1}. ${t}`)
    .join('\n')}\n\n`;
}

function validateList(items: unknown, min: number, max: number): string[] {
  if (!Array.isArray(items)) throw new Error('Expected a list from the model');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const it of items) {
    const s = clean(it, 300);
    const key = s.toLowerCase();
    if (s && !seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  if (out.length < min) throw new Error(`Model returned too few items (${out.length})`);
  return out.slice(0, max);
}

const listSchema = (min: number, max: number) => ({
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'string' }, minItems: min, maxItems: max } },
  required: ['items'],
  additionalProperties: false,
});

const textSchema = (field: string) => ({
  type: 'object',
  properties: { [field]: { type: 'string' } },
  required: [field],
  additionalProperties: false,
});

/** P2: r4 (prompt extracted from the selected node) -> [model_1 generate] -> r5 */
export async function answer(input: { prompt: string; context?: string[] }) {
  const prompt = clean(input.prompt);
  if (!prompt) throw new Error('Empty prompt');
  const text = await callModel({
    role: 'model_1',
    prompt: `${contextBlock(input.context)}Respond to:\n${prompt}`,
  });
  return { text };
}

/** P3: r7 (composed "elaborate" instruction) -> [model_1 generate] -> r8 */
export async function elaborate(input: { text: string; context?: string[] }) {
  const text = await callModel({
    role: 'model_1',
    prompt:
      `${contextBlock(input.context)}Elaborate on the following, going one level deeper with ` +
      `mechanisms, nuances and a concrete example:\n"""${clean(input.text)}"""`,
  });
  return { text };
}

/** P4 and P15: r10 / r37 (composed subtopic instruction) -> [model_2 generate] -> r11* / r38* */
export async function subtopics(input: { text: string; context?: string[] }) {
  const out = await callModel<{ items: string[] }>({
    role: 'model_2',
    schema: listSchema(3, 6),
    prompt:
      `${contextBlock(input.context)}Break this topic into 3 to 6 distinct subtopics worth ` +
      `exploring next. Each item is a short noun phrase.\nTopic:\n"""${clean(input.text)}"""`,
  });
  return { items: validateList(out.items, 1, 6) };
}

/** P5: r13 (composed question instruction) -> [model_2 generate] -> r14* */
export async function questions(input: { text: string; context?: string[] }) {
  const out = await callModel<{ items: string[] }>({
    role: 'model_2',
    schema: listSchema(3, 5),
    prompt:
      `${contextBlock(input.context)}Write 3 to 5 insightful follow-up questions a curious ` +
      `learner would ask next about this. Each item is one question ending in "?".\n` +
      `Text:\n"""${clean(input.text)}"""`,
  });
  return { items: validateList(out.items, 1, 5).map((q) => (q.endsWith('?') ? q : q + '?')) };
}

/** P6: r5 + r15 (follow-up instruction) -> [model_1 generate] -> r16 */
export async function followup(input: {
  question?: string;
  answer: string;
  thread?: { q: string; a: string }[];
  instruction: string;
}) {
  const history = (input.thread ?? [])
    .map((t) => `User: ${clean(t.q, 800)}\nAssistant: ${clean(t.a, 1500)}`)
    .join('\n');
  const text = await callModel({
    role: 'model_1',
    prompt:
      (input.question ? `Original question: ${clean(input.question)}\n` : '') +
      `Your earlier answer:\n"""${clean(input.answer)}"""\n` +
      (history ? `Follow-up conversation so far:\n${history}\n` : '') +
      `\nThe user now asks about this answer: ${clean(input.instruction)}\n` +
      `Reply briefly (under 150 words).`,
  });
  return { text };
}

/** P7: r5 -> [tool compose] r17* -> [model_2 generate] -> r18* (keywords) + r19 (summary) + r20* (key points) */
export async function zoomLevels(input: { answer: string }) {
  const answerText = clean(input.answer, 6000);
  if (!answerText) throw new Error('Empty answer');
  const prompts = {
    keywords: `List the 3 to 6 most important keywords or short key phrases (1-3 words each) of this text.\n"""${answerText}"""`,
    summary: `Summarize this text in a single sentence of at most 30 words.\n"""${answerText}"""`,
    points: `Extract 3 to 5 key points of this text, each a terse phrase under 12 words.\n"""${answerText}"""`,
  };
  const [kw, sum, pts] = await Promise.all([
    callModel<{ items: string[] }>({ role: 'model_2', schema: listSchema(1, 6), prompt: prompts.keywords }),
    callModel<{ summary: string }>({ role: 'model_2', schema: textSchema('summary'), prompt: prompts.summary }),
    callModel<{ items: string[] }>({ role: 'model_2', schema: listSchema(1, 5), prompt: prompts.points }),
  ]);
  const summary = clean(sum.summary, 400);
  if (!summary) throw new Error('Empty summary');
  return {
    keywords: validateList(kw.items, 1, 6),
    summary,
    points: validateList(pts.items, 1, 5),
  };
}

export const CONCEPT_ACTIONS = {
  explain: 'Explain this concept simply, as if to a smart newcomer',
  example: 'Give one vivid, concrete example of this concept and explain why it fits',
  importance: 'Explain why this concept matters and what depends on it',
} as const;
export type ConceptAction = keyof typeof CONCEPT_ACTIONS;

/** P11: r26 + r27 (action) -> [tool compose] r28 -> [model_1 generate] -> r29 */
export async function concept(input: { concept: string; action: ConceptAction; source?: string }) {
  const instr = CONCEPT_ACTIONS[input.action];
  if (!instr) throw new Error('Unknown concept action');
  const text = await callModel({
    role: 'model_1',
    prompt:
      (input.source ? `The concept was highlighted in this passage:\n"""${clean(input.source)}"""\n\n` : '') +
      `${instr}.\nConcept: "${clean(input.concept, 500)}"`,
  });
  return { text };
}

/** P14: r31* (all node texts of a canvas) -> [model_2 generate] -> r32 (label) */
export async function canvasTitle(input: { texts: string[] }) {
  const texts = (input.texts ?? []).map((t) => clean(t, 600)).filter(Boolean).slice(0, 40);
  if (!texts.length) throw new Error('Canvas is empty');
  const out = await callModel<{ title: string }>({
    role: 'model_2',
    schema: textSchema('title'),
    prompt:
      `These are the notes on one canvas. Give the canvas a title of 2 to 6 words that names ` +
      `their common topic.\n${texts.map((t) => `- ${t}`).join('\n')}`,
  });
  const title = clean(out.title, 80).replace(/^["']|["']$/g, '');
  if (!title) throw new Error('Empty title');
  return { title };
}

/** P17: r33 + r42 (selected canvas) -> [tool compose] r43 -> [model_2 generate] -> r44 */
export async function broaderTopic(input: { topic: string; siblings?: string[]; parent?: string }) {
  const out = await callModel<{ topic: string }>({
    role: 'model_2',
    schema: textSchema('topic'),
    prompt:
      `Propose a broader topic (2 to 5 words) that "${clean(input.topic, 200)}" would be a ` +
      `subtopic of.` +
      (input.siblings?.length ? ` It should also fit these related topics: ${input.siblings.map((s) => `"${clean(s, 100)}"`).join(', ')}.` : '') +
      (input.parent ? ` It must itself fit under "${clean(input.parent, 100)}".` : ''),
  });
  const topic = clean(out.topic, 80);
  if (!topic) throw new Error('Empty topic');
  return { topic };
}
