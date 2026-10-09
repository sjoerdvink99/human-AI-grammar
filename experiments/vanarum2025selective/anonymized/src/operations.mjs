// One function per model transformation in design.json. Each prompt is built
// only from the representations in the state that precedes the step.
import { callModel } from './model.mjs';

const SYSTEM = 'You are a thoughtful writing partner inside a co-writing studio. ' +
  'You help a writer develop their own piece; you never lecture. ' +
  'Write in plain prose without markdown headings. Reply only with the requested JSON.';

const str = { type: 'string' };
const strList = (min, max) => ({ type: 'array', items: str, minItems: min, maxItems: max });

export class ValidationError extends Error {}

function need(text, name, max = 20000) {
  if (typeof text !== 'string' || !text.trim()) throw new ValidationError(`${name} is required`);
  if (text.length > max) throw new ValidationError(`${name} is too long (max ${max} chars)`);
  return text.trim();
}

function cleanList(list, name, min, max) {
  if (!Array.isArray(list)) throw new Error(`Model output ${name} is not a list`);
  const items = list.map((s) => String(s ?? '').trim()).filter(Boolean);
  if (items.length < min) throw new Error(`Model returned too few ${name}`);
  return items.slice(0, max);
}

function cleanText(text, name) {
  const t = String(text ?? '').trim();
  if (!t) throw new Error(`Model returned an empty ${name}`);
  return t;
}

// 1. (r1 brief) -> [model generate]~ -> (r2 guidingQuestions)
export async function generateGuidingQuestions({ brief }) {
  brief = need(brief, 'brief', 4000);
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { questions: strList(3, 6) }, required: ['questions'] },
    prompt: `A writer wants to write the following:\n"""${brief}"""\n\n` +
      'Ask 3 to 6 open, concrete questions that help them recall material, clarify what they want to say, ' +
      'and find specific details. Questions should be answerable in a few sentences. Do not write any of the piece.',
  });
  return { guidingQuestions: cleanList(out.questions, 'questions', 1, 6) };
}

// 3. (r3 notes) -> [model generate]~ -> (r3 notes) + (r4 followUps)
export async function generateFollowUps({ notes }) {
  notes = need(notes, 'notes');
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { followUps: strList(2, 4) }, required: ['followUps'] },
    prompt: `These are a writer's notes for a piece they are developing:\n"""${notes}"""\n\n` +
      'Ask 2 to 4 follow-up questions that dig into gaps, vague spots, or promising details in these notes. ' +
      'Refer to specifics from the notes. Do not summarise or write the piece.',
  });
  return { followUps: cleanList(out.followUps, 'follow-up questions', 1, 4) };
}

// 5. (r3 notes) -> [model compose]~ -> (r5 synthesis)
export async function composeSynthesis({ notes }) {
  notes = need(notes, 'notes');
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { synthesis: str }, required: ['synthesis'] },
    prompt: `Writer's notes:\n"""${notes}"""\n\n` +
      'Compose these notes into one coherent synthesis of 150-250 words: the core idea the writer seems to be reaching for, ' +
      'the main themes, and the most vivid concrete material. Use only what is in the notes; keep the writer\'s own phrases where they are strong.',
  });
  return { synthesis: cleanText(out.synthesis, 'synthesis') };
}

// 6. (r5 synthesis) -> [model generate]~ -> (r6 directions)*
export async function generateDirections({ synthesis }) {
  synthesis = need(synthesis, 'synthesis');
  const dir = { type: 'object', properties: { title: str, description: str }, required: ['title', 'description'] };
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { directions: { type: 'array', items: dir, minItems: 3, maxItems: 3 } }, required: ['directions'] },
    prompt: `Synthesis of a writer's material:\n"""${synthesis}"""\n\n` +
      'Propose exactly 3 clearly different directions the piece could take (different angle, structure, or tone). ' +
      'For each give a short title and a 2-4 sentence description of how the piece would go.',
  });
  if (!Array.isArray(out.directions)) throw new Error('Model output directions is not a list');
  const directions = out.directions
    .map((d) => ({ title: String(d?.title ?? '').trim(), description: String(d?.description ?? '').trim() }))
    .filter((d) => d.title && d.description);
  if (directions.length < 2) throw new Error('Model returned too few directions');
  return { directions: directions.slice(0, 3) };
}

// 9. (r7 chosenDirection) + (r8 writerPassage) -> [model generate]~ -> (r9 draft)
export async function generateDraft({ chosenDirection, writerPassage }) {
  chosenDirection = need(chosenDirection, 'chosen direction', 4000);
  writerPassage = need(writerPassage, 'your passage');
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { draft: str }, required: ['draft'] },
    prompt: `Chosen direction:\n"""${chosenDirection}"""\n\nThe writer's own passage:\n"""${writerPassage}"""\n\n` +
      'Write a full draft (about 400-700 words, several paragraphs separated by blank lines) that follows the chosen direction ' +
      'and builds on the writer\'s passage, matching their voice. Include their passage, lightly edited at most.',
  });
  return { draft: cleanText(out.draft, 'draft') };
}

// 11. (r9 draft) + (r10 revisionText) -> [model modify]~ -> (r9 draft)
export async function modifyDraft({ draft, revisionText }) {
  draft = need(draft, 'draft', 40000);
  revisionText = need(revisionText, 'revision text');
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { draft: str, changeSummary: str }, required: ['draft', 'changeSummary'] },
    prompt: `Current draft:\n"""${draft}"""\n\nText the writer wrote to work into the draft:\n"""${revisionText}"""\n\n` +
      'Revise the draft by incorporating the writer\'s text: if it is new material, weave it in; if it is a rewrite of a passage, ' +
      'replace that passage; if it reads as an instruction, follow it. Keep everything else as unchanged as possible. ' +
      'Keep paragraphs separated by blank lines. Also give a one-sentence summary of what changed.',
  });
  return { draft: cleanText(out.draft, 'draft'), changeSummary: String(out.changeSummary ?? '').trim() };
}

// 13. (r11 keptPassages) -> [model compose]~ -> (r12 finalPiece)
export async function composeFinal({ keptPassages }) {
  if (!Array.isArray(keptPassages)) throw new ValidationError('kept passages must be a list');
  const passages = keptPassages.map((p) => String(p ?? '').trim()).filter(Boolean);
  if (!passages.length) throw new ValidationError('Select at least one passage to keep');
  const out = await callModel({
    system: SYSTEM,
    schema: { type: 'object', properties: { finalPiece: str }, required: ['finalPiece'] },
    prompt: 'The writer kept these passages, in this order:\n' +
      passages.map((p, i) => `[${i + 1}] """${p}"""`).join('\n\n') +
      '\n\nCompose them into one finished, coherent piece. Preserve the kept passages\' wording as much as possible; ' +
      'add only the minimal transitions needed so it reads smoothly. Paragraphs separated by blank lines.',
  });
  return { finalPiece: cleanText(out.finalPiece, 'final piece') };
}

export const operations = {
  'guiding-questions': generateGuidingQuestions,
  'follow-ups': generateFollowUps,
  synthesis: composeSynthesis,
  directions: generateDirections,
  draft: generateDraft,
  revise: modifyDraft,
  final: composeFinal,
};
