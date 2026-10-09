// [tool_1 compose] steps: deterministic assembly of model requests from the preceding state.
import type {
  Book, Exemplar, GenerationRequest, GenerationSettings, ModifyRequest, Question, QuestionType, RetypeRequest,
} from '../src/types.js';

/** P1 [tool_1 compose]: r5 + r2* + r3* + r4 + r6 → r7. */
export function composeGenerationRequest(
  book: Book, questionTypes: QuestionType[], exemplars: Exemplar[], guidelines: string, settings: GenerationSettings,
): GenerationRequest {
  return { book, questionTypes, exemplars, guidelines, settings };
}

/** P3 [tool_1 compose]: r5 + r8* + r9* + r11 → r12. */
export function composeModifyRequest(
  book: Book, questions: Question[], questionId: string, selectedTypes: string[], questionTypes: QuestionType[],
): ModifyRequest {
  const question = questions.find((q) => q.id === questionId);
  if (!question) throw new Error(`Unknown question ${questionId}`);
  return { book, question, selectedTypes, questionTypes, otherQuestions: questions.filter((q) => q.id !== questionId) };
}

/** P4 [tool_1 compose]: r5 + r8_2* + r9* → r13. */
export function composeRetypeRequest(
  book: Book, questions: Question[], selectedTypes: string[], questionTypes: QuestionType[],
): RetypeRequest {
  return { book, questions, selectedTypes, questionTypes };
}

/** Render a book as numbered page text for prompts. */
export function bookText(book: Book): string {
  return book.pages.map((p, i) => `Page ${i}: ${p.text}`).join('\n');
}
