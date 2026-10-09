// Loads the predefined content: books_1*, visual_contexts_1*, frameworks_1*, prompt_instructions_1.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'data');
const load = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

export const books = load('books.json');
export const visualContexts = load('visual_contexts.json');
export const frameworks = load('frameworks.json');
export const promptInstructions = readFileSync(join(dir, 'prompt_instructions.md'), 'utf8');

export const findBook = (id) => books.find((b) => b.id === id);
export const findFramework = (grade, subject) => frameworks.find((f) => f.grade === grade && f.subject === subject);
export function findConcept(conceptId) {
  for (const f of frameworks) {
    const c = f.concepts.find((x) => x.id === conceptId);
    if (c) return { ...c, grade: f.grade, subject: f.subject };
  }
  return null;
}
export const visualContextFor = (bookId, page) =>
  visualContexts.find((v) => v.bookId === bookId && v.page === page)?.description ?? '';

export const EXPRESSIONS = ['happy', 'curious', 'thinking', 'excited', 'encouraging', 'surprised', 'calm'];
export const CONTENT_FIELDS = ['question', 'choices', 'explanation', 'motivation'];
// Regenerable components; "quiz" = question + choices + answerIndex.
export const REGEN_COMPONENTS = ['quiz', 'explanation', 'motivation'];
