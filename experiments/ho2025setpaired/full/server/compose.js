// [tool_1 compose] steps: deterministic assembly of model requests from the current state.
import { findBook, findFramework, findConcept, visualContextFor, promptInstructions, REGEN_COMPONENTS } from './data.js';

export class RequestError extends Error { constructor(m) { super(m); this.status = 400; } }

/** The book_1 page as the model sees it: text plus the visual description of its image. */
function pageView(book, page) {
  return { page, text: book.pages[page].text, illustration: visualContextFor(book.id, page) };
}

/** P1: book_1 + visual_contexts_1* + frameworks_1* + prompt_instructions_1 + settings_1 → generation_request_1 */
export function composeGenerationRequest({ bookId, grade, subject }) {
  const book = findBook(bookId);
  if (!book) throw new RequestError(`unknown book ${bookId}`);
  const framework = findFramework(grade, subject);
  if (!framework) throw new RequestError(`no framework for grade ${grade} / ${subject}`);
  return {
    book: { id: book.id, title: book.title },
    settings: { grade, subject },
    pages: book.pages.map((_, i) => pageView(book, i)),
    framework: { grade, subject, concepts: framework.concepts },
    instructions: promptInstructions,
  };
}

/** P3: book_1 + concepts_1* + learning_contents_1* + content_parts_1 → regeneration_request_1 */
export function composeRegenerationRequest({ bookId, page, components, conceptId, current }) {
  const book = findBook(bookId);
  if (!book || !book.pages[page]) throw new RequestError('unknown book or page');
  const comps = components === 'all' ? [...REGEN_COMPONENTS] : components;
  if (!Array.isArray(comps) || !comps.length || comps.some((c) => !REGEN_COMPONENTS.includes(c)))
    throw new RequestError(`components must be "all" or a subset of ${REGEN_COMPONENTS.join(', ')}`);
  const concept = findConcept(conceptId);
  if (!concept) throw new RequestError(`unknown concept ${conceptId}`);
  return { book: { id: book.id, title: book.title }, ...pageView(book, page), concept, components: comps, current };
}

/** P4: book_1 + concepts_2* + learning_contents_1* → concept_request_1 */
export function composeConceptRequest({ bookId, page, conceptId, previous }) {
  const book = findBook(bookId);
  if (!book || !book.pages[page]) throw new RequestError('unknown book or page');
  const concept = findConcept(conceptId);
  if (!concept) throw new RequestError(`unknown concept ${conceptId}`);
  return { book: { id: book.id, title: book.title }, ...pageView(book, page), concept, previous };
}
