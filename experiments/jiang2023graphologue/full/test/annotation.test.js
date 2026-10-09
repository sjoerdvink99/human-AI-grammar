import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseParagraph, findAnnotationErrors, replaceSentences, trimEntity, mergeEntities,
  sanitizeSummary, splitParagraphs, splitSentences, appendToParagraph, maxEntityId, segmentParagraph,
} from '../public/lib/annotation.js';
import { buildDiagram, filterBySaliency, mergeDiagrams, collapseLeaves, layoutDiagram } from '../public/lib/graph.js';
import { renderMarkdown } from '../public/lib/markdown.js';
import { extractJson, validateCorrections } from '../public/lib/json.js';
import { composeInitialPrompt, composeCorrectionPrompt, ANNOTATION_RULES } from '../public/lib/prompts.js';
import { renderDiagramSVG } from '../public/lib/diagramView.js';

const P = '[Photosynthesis ($N1)] [takes place in ($R, $N1, $N2, $H)] [chloroplasts ($N2)], which [contain ($R, $N2, $N3, $L)] [chlorophyll ($N3)]. [It ($N3)] is green.';

test('extract: plain text, entities, relationships', () => {
  const p = parseParagraph(P, 0);
  assert.equal(p.text, 'Photosynthesis takes place in chloroplasts, which contain chlorophyll. It is green.');
  assert.deepEqual(p.entities.map((e) => e.id), [1, 2, 3, 3]);
  assert.equal(p.relationships.length, 2);
  assert.equal(p.relationships[1].saliency, 'L');
  assert.equal(p.text.slice(p.entities[1].start, p.entities[1].end), 'chloroplasts');
  assert.equal(p.sentences.length, 2);
  const segs = segmentParagraph(p);
  assert.equal(segs[0].segments.filter((s) => s.entity).length, 3);
});

test('evaluate: orphan entity and dangling relationship', () => {
  const bad = '[A ($N1)] [causes ($R, $N1, $N9, $H)] stuff. [B ($N2)] is alone.';
  const errs = findAnnotationErrors(bad);
  assert.ok(errs.some((e) => e.type === 'dangling_relationship' && e.sentenceIndex === 0));
  assert.ok(errs.some((e) => e.type === 'orphan_entity' && e.sentenceIndex === 1));
  assert.equal(findAnnotationErrors(P).length, 0);
});

test('modify: replace sentences, trim, merge, append', () => {
  assert.equal(replaceSentences('One. Two. Three.', [{ index: 1, sentence: 'Deux.' }]), 'One. Deux. Three.');
  assert.deepEqual(splitSentences('A [x. y ($N1)] b. C.'), ['A [x. y ($N1)] b.', 'C.']);
  const t = trimEntity(P, 2);
  assert.ok(!t.includes('$N2'));
  assert.ok(t.includes('takes place in chloroplasts'));
  const m = mergeEntities(P, 3, 2);
  assert.ok(!m.includes('$N3'));
  assert.ok(m.includes('[It ($N2)]'));
  assert.ok(!m.includes('$R, $N2, $N2')); // self-relationship dropped
  assert.equal(appendToParagraph('A.', 'B.\n\nC.'), 'A. B. C.');
  assert.equal(maxEntityId([P, '[x ($R, $N1, $N12, $H)]']), 12);
});

test('summary validation keeps only known ids and high-saliency relationships', () => {
  const s = sanitizeSummary('[Photosynthesis ($N1)] [uses ($R, $N1, $N7, $H)] [light ($N7)] in [chloroplasts ($N2)] that [hold ($R, $N2, $N3, $L)] [it ($N3)].', new Set([1, 2, 3]));
  assert.ok(!s.includes('$N7'));
  assert.ok(!s.includes('$L'));
  assert.ok(s.includes('[Photosynthesis ($N1)]'));
});

test('splitParagraphs', () => {
  assert.deepEqual(splitParagraphs('a\nb\n\n\nc\n'), ['a b', 'c']);
});

test('graph: build, filter, merge, collapse, layout, render', () => {
  const p0 = parseParagraph(P, 0);
  const p1 = parseParagraph('[chloroplasts ($N2)] [sit in ($R, $N2, $N5, $H)] [leaves ($N5)].', 1);
  const d0 = buildDiagram(p0.entities, p0.relationships);
  const d1 = buildDiagram(p1.entities, p1.relationships);
  assert.equal(d0.nodes.length, 3);
  assert.equal(filterBySaliency(d0, 'high').edges.length, 1);
  const m = mergeDiagrams([d0, d1]);
  assert.equal(m.nodes.length, 4);
  assert.deepEqual(m.nodes.find((n) => n.id === 2)?.paras, [0, 1]);
  const c = collapseLeaves(m, 2);
  assert.deepEqual([...c.leafIds].sort(), [1, 3, 5]);
  const lay = layoutDiagram(m);
  assert.equal(lay.pos.size, 4);
  assert.ok(lay.pos.get(1).y < lay.pos.get(2).y);
  const svg = renderDiagramSVG(m, { scope: 'x' });
  assert.ok(svg.includes('data-node="5"'));
});

test('markdown outline rendering escapes and nests', () => {
  const html = renderMarkdown('### Title\n- a <b>\n  - b\n- c');
  assert.equal(html, '<h4>Title</h4><ul><li>a &lt;b&gt;<ul><li>b</li></ul></li><li>c</li></ul>');
});

test('json extraction and correction validation', () => {
  const obj = extractJson('```json\n{"sentences":[{"index":0,"sentence":"x"},{"index":5,"sentence":"y"}]}\n```');
  assert.deepEqual(validateCorrections(obj, 2), [{ index: 0, sentence: 'x' }]);
});

test('prompts contain the representations of the preceding state', () => {
  const ip = composeInitialPrompt('Why is the sky blue?');
  assert.ok(ip.user.includes(ANNOTATION_RULES) && ip.user.includes('Why is the sky blue?'));
  const cp = composeCorrectionPrompt('x', ['S0.', 'S1.'], [{ type: 'orphan_entity', sentenceIndex: 1, detail: 'D' }]);
  assert.ok(cp.user.includes('Sentence 1: S1.') && cp.user.includes('- D'));
});
