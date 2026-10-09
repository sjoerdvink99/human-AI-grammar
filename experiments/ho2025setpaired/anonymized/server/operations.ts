// [model …] steps. One prompt per operation, built only from the representations in the preceding state.
import { randomUUID } from 'node:crypto';
import { callModelJson } from './llm.js';
import { bookText } from './compose.js';
import { TONES, type Book, type GenerationRequest, type ModifyRequest, type Question, type RetypeRequest, type Tone } from '../src/types.js';

const SYSTEM = 'You help parents prepare reading-time questions for young children. Reply with JSON only, no prose.';

// ---------- validation (constraints enforced where the representation is produced) ----------

function validateTypes(v: unknown, allowed: string[]): string[] {
  const arr = (v as { types?: unknown })?.types ?? v;
  if (!Array.isArray(arr)) throw new Error('expected {"types": [...]}');
  const types = [...new Set(arr.map(String).filter((t) => allowed.includes(t)))];
  if (types.length === 0) throw new Error(`types must be chosen from ${allowed.join(', ')}`);
  return types;
}

export function validateQuestion(v: unknown, book: Book, allowedTypes: string[], id?: string): Question {
  const q = v as Partial<Question>;
  if (!q || typeof q.question !== 'string' || !q.question.trim()) throw new Error('question text missing');
  const page = Number(q.page);
  if (!Number.isInteger(page) || page < 0 || page >= book.pages.length) throw new Error(`page must be 0..${book.pages.length - 1}`);
  if (!allowedTypes.includes(String(q.type))) throw new Error(`type must be one of ${allowedTypes.join(', ')}`);
  if (!Array.isArray(q.choices) || q.choices.length !== 3) throw new Error('exactly 3 choices required');
  const choices = q.choices.map((c) => String(c).trim());
  if (new Set(choices).size !== 3 || choices.some((c) => !c)) throw new Error('choices must be distinct and non-empty');
  const answer = String(q.answer ?? '').trim();
  if (!choices.includes(answer)) throw new Error('answer must be one of the choices');
  return { id: id ?? randomUUID(), page, type: String(q.type), question: q.question.trim(), choices, answer };
}

function validateQuestions(v: unknown, book: Book, allowed: string[], min: number): Question[] {
  const arr = (v as { questions?: unknown })?.questions ?? v;
  if (!Array.isArray(arr)) throw new Error('expected {"questions": [...]}');
  const qs = arr.map((q) => validateQuestion(q, book, allowed));
  if (qs.length < min) throw new Error(`expected at least ${min} questions`);
  return qs.sort((a, b) => a.page - b.page);
}

// ---------- P1 [model select]: r5 + r7 → r8* ----------
export async function selectQuestionTypes(req: GenerationRequest): Promise<string[]> {
  const ids = req.questionTypes.map((t) => t.id);
  const prompt = `Choose which question types suit this storybook for a ${req.settings.childAge}-year-old.
Parent's focus: ${req.settings.focus || '(none)'}
Pick 2 to 4 types that the story supports well.

Question types:
${req.questionTypes.map((t) => `- ${t.id}: ${t.description}`).join('\n')}

Book "${req.book.title}":
${bookText(req.book)}

Reply as {"types": ["<id>", ...]}.`;
  return callModelJson(SYSTEM, prompt, (v) => validateTypes(v, ids));
}

// ---------- P1 [model generate]~: r5 + r7 + r8* → r9* ----------
export async function generateQuestions(req: GenerationRequest, selectedTypes: string[]): Promise<Question[]> {
  const n = req.settings.numQuestions;
  const prompt = `Guidelines from the parent:
${req.guidelines}

Write ${n} questions for a ${req.settings.childAge}-year-old about the book below.
Parent's focus: ${req.settings.focus || '(none)'}
Use only these question types: ${selectedTypes.join(', ')}.
${req.questionTypes.filter((t) => selectedTypes.includes(t.id)).map((t) => `- ${t.id}: ${t.description}`).join('\n')}

Examples of good questions:
${req.exemplars.map((e) => JSON.stringify(e)).join('\n')}

Book "${req.book.title}" (pages numbered from 0):
${bookText(req.book)}

Each question is asked right after its page is read.
Reply as {"questions": [{"page": <int>, "type": "<type id>", "question": "...", "choices": ["a","b","c"], "answer": "<one of choices>"}]}.`;
  return callModelJson(SYSTEM, prompt, (v) => validateQuestions(v, req.book, selectedTypes, Math.min(n, 1)).slice(0, n));
}

// ---------- P3 [model modify]~: r5 + r8* + r9* + r12 → r9_2* ----------
export async function modifyQuestion(req: ModifyRequest): Promise<Question> {
  const prompt = `Rewrite this one question so it is different from and better than the current version.
Keep it on page ${req.question.page} unless another page fits much better. Avoid duplicating the other questions.
Allowed types: ${req.selectedTypes.join(', ')}.
${req.questionTypes.filter((t) => req.selectedTypes.includes(t.id)).map((t) => `- ${t.id}: ${t.description}`).join('\n')}

Book "${req.book.title}":
${bookText(req.book)}

Current question: ${JSON.stringify({ page: req.question.page, type: req.question.type, question: req.question.question, choices: req.question.choices, answer: req.question.answer })}
Other questions: ${JSON.stringify(req.otherQuestions.map((q) => q.question))}

Reply as {"page": <int>, "type": "<type id>", "question": "...", "choices": ["a","b","c"], "answer": "<one of choices>"}.`;
  return callModelJson(SYSTEM, prompt, (v) => validateQuestion(v, req.book, req.selectedTypes, req.question.id));
}

// ---------- P4 [model modify]~: r5 + r8_2* + r9* + r13 → r9_2* ----------
export async function retypeQuestions(req: RetypeRequest): Promise<Question[]> {
  const n = req.questions.length;
  const prompt = `The parent changed which question types they want. Revise the question set so every question uses one of the new types.
Keep questions whose type is still allowed unchanged (return them as-is, with their "id"). Replace the others with new questions (no "id").
Try to cover each new type at least once. Keep ${n} questions in total.
New allowed types: ${req.selectedTypes.join(', ')}.
${req.questionTypes.filter((t) => req.selectedTypes.includes(t.id)).map((t) => `- ${t.id}: ${t.description}`).join('\n')}

Book "${req.book.title}":
${bookText(req.book)}

Current questions: ${JSON.stringify(req.questions)}

Reply as {"questions": [{"id"?: "...", "page": <int>, "type": "<type id>", "question": "...", "choices": ["a","b","c"], "answer": "<one of choices>"}]}.`;
  return callModelJson(SYSTEM, prompt, (v) => {
    const arr = (v as { questions?: unknown[] })?.questions;
    if (!Array.isArray(arr)) throw new Error('expected {"questions": [...]}');
    const known = new Set(req.questions.map((q) => q.id));
    return arr
      .map((q) => {
        const id = (q as { id?: string }).id;
        return validateQuestion(q, req.book, req.selectedTypes, id && known.has(id) ? id : undefined);
      })
      .sort((a, b) => a.page - b.page);
  });
}

// ---------- P7 [model select]: r16 → r17 ----------
export async function selectTone(question: Question, pageText: string): Promise<Tone> {
  const prompt = `Pick the voice tone a narrator should use to ask a young child this question after reading the page.
Page: ${pageText}
Question: ${question.question}
Tones: ${TONES.join(', ')}.
Reply as {"tone": "<tone>"}.`;
  return callModelJson(SYSTEM, prompt, (v) => {
    const t = String((v as { tone?: string })?.tone ?? '').toLowerCase();
    if (!(TONES as readonly string[]).includes(t)) throw new Error(`tone must be one of ${TONES.join(', ')}`);
    return t as Tone;
  });
}
