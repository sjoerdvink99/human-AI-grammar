import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setProvider } from '../server/model.js';
import { composeGenerationRequest, composeRegenerationRequest, composeConceptRequest } from '../server/compose.js';
import { validateConcepts, validateLearningContent, validateExpression, validateRegeneration } from '../server/validate.js';
import { selectConcepts, generateLearningContents, regenerateContent } from '../server/operations.js';
import { findFramework, books } from '../server/data.js';
import { assignByMode, reassign, isCustomized } from '../public/delegation.js';
import { buildSequence, currentComponent, navigate } from '../public/session.js';

const good = { question: 'Where did Pip jump?', choices: ['In a puddle', 'On a tree', 'In a box'], answerIndex: 0, explanation: 'Pip jumped in the puddle by the barn.', motivation: 'Great listening!' };

test('composeGenerationRequest gathers book, visual contexts, framework and instructions', () => {
  const r = composeGenerationRequest({ bookId: 'pip-puddle', grade: '1', subject: 'Science' });
  assert.equal(r.pages.length, 5);
  assert.ok(r.pages[0].illustration.includes('duckling'));
  assert.equal(r.framework.concepts.length, 4);
  assert.ok(r.instructions.length > 100);
  assert.throws(() => composeGenerationRequest({ bookId: 'nope', grade: '1', subject: 'Science' }));
});

test('validateConcepts only accepts framework concepts, one per page', () => {
  const fw = findFramework('K', 'Math');
  const ok = validateConcepts({ concepts: [0, 1].map((page) => ({ page, conceptId: 'K-MATH-1' })) }, 2, fw);
  assert.equal(ok.length, 2);
  assert.throws(() => validateConcepts({ concepts: [{ page: 0, conceptId: 'K-SCI-1' }] }, 1, fw), /not in the framework/);
  assert.throws(() => validateConcepts({ concepts: [{ page: 0, conceptId: 'K-MATH-1' }] }, 2, fw), /missing/);
});

test('validateLearningContent enforces 3 choices, answer index and speakable text', () => {
  assert.equal(validateLearningContent(good, 0, 'X').answerIndex, 0);
  assert.throws(() => validateLearningContent({ ...good, choices: ['a', 'b'] }, 0, 'X'));
  assert.throws(() => validateLearningContent({ ...good, answerIndex: 3 }, 0, 'X'));
  assert.throws(() => validateLearningContent({ ...good, motivation: 'Great job 🎉' }, 0, 'X'), /spoken/);
});

test('validateRegeneration replaces only requested components', () => {
  const cur = { ...good, page: 0, conceptId: 'X' };
  const next = validateRegeneration({ motivation: 'You are a star reader!' }, ['motivation'], cur);
  assert.equal(next.motivation, 'You are a star reader!');
  assert.equal(next.question, cur.question);
});

test('validateExpression accepts only predefined expressions', () => {
  assert.equal(validateExpression({ expression: 'Happy' }), 'happy');
  assert.throws(() => validateExpression({ expression: 'angry' }));
});

test('model operations use the provider and retry on invalid JSON', async () => {
  const req = composeGenerationRequest({ bookId: 'cat-cafe', grade: 'K', subject: 'Math' });
  let calls = 0;
  setProvider(async (prompt) => {
    calls++;
    if (prompt.includes('select the ONE educational concept')) {
      if (calls === 1) return 'not json';
      return JSON.stringify({ concepts: req.pages.map((p) => ({ page: p.page, conceptId: 'K-MATH-1' })) });
    }
    return '```json\n' + JSON.stringify({ pages: req.pages.map((p) => ({ page: p.page, ...good })) }) + '\n```';
  });
  const concepts = await selectConcepts(req);
  assert.equal(calls, 2);
  const contents = await generateLearningContents(req, concepts);
  assert.equal(contents.length, 5);
  assert.equal(contents[2].conceptId, 'K-MATH-1');

  setProvider(async () => JSON.stringify({ explanation: 'Two and two make four cups.' }));
  const rr = composeRegenerationRequest({ bookId: 'cat-cafe', page: 1, components: ['explanation'], conceptId: 'K-MATH-3', current: contents[1] });
  const out = await regenerateContent(rr);
  assert.equal(out.explanation, 'Two and two make four cups.');
  assert.equal(out.motivation, contents[1].motivation);
  assert.throws(() => composeConceptRequest({ bookId: 'cat-cafe', page: 1, conceptId: 'bogus' }));
});

test('assignByMode and reassign build delegation', () => {
  const d = assignByMode('parent_led', 3);
  assert.equal(d.pages[0].reading, 'parent');
  assert.equal(d.pages[0].explanation, 'robot');
  assert.ok(assignByMode('robot_takeover', 1).pages.every((p) => Object.values(p).every((o) => o === 'robot')));
  assert.ok(assignByMode('parent_takeover', 1).pages.every((p) => Object.values(p).every((o) => o === 'parent')));
  const d2 = reassign(d, 1, 'quiz', 'robot');
  assert.equal(d2.pages[1].quiz, 'robot');
  assert.equal(d.pages[1].quiz, 'parent');
  assert.ok(isCustomized(d2) && !isCustomized(d));
  assert.ok(reassign(d, 'all', 'reading', 'robot').pages.every((p) => p.reading === 'robot'));
});

test('session sequence, current component and navigation loop', () => {
  const book = books[0];
  const contents = book.pages.map((_, page) => ({ ...good, page }));
  const d = assignByMode('robot_led', book.pages.length);
  assert.equal(buildSequence(5).length, 20);
  const c0 = currentComponent(book, contents, d, 0);
  assert.deepEqual([c0.component, c0.owner, c0.text], ['reading', 'robot', book.pages[0].text]);
  const c1 = currentComponent(book, contents, d, 1);
  assert.match(c1.text, /Is it In a puddle, On a tree, or In a box\?/);
  assert.equal(currentComponent(book, contents, d, 3).owner, 'parent');
  assert.equal(navigate(4, 'repeat'), 4);
  assert.equal(navigate(4, 'next'), 5);
  assert.equal(currentComponent(book, contents, d, 20), null);
});
