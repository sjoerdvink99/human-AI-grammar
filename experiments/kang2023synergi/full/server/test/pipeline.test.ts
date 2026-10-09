import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMarkers, resolveMarkers, splitSentences, extractCitationContexts } from '../src/pipeline/parsePdf.js';
import { agglomerate, clusterHierarchy, cutTree, filterContexts } from '../src/pipeline/filterCluster.js';
import { beliefPropagation } from '../src/pipeline/rank.js';
import { assembleThreads } from '../src/pipeline/assemble.js';
import { parseJsonLoose } from '../src/model/provider.js';
import { normalize } from '../src/model/embeddings.js';
import { deriveReferences, merge, move, insertAt } from '../../client/src/lib/outline.js';
import type { BibEntry, CitationContext, OutlineNode, Work } from '../src/types.js';

const work = (id: string, title = id): Work => ({ id, title, authors: ['A B'] });

test('findMarkers: numeric ranges, parenthetical and narrative author-year', () => {
  assert.deepEqual(findMarkers('as shown [3, 5-7].')[0].keys, ['3', '5', '6', '7']);
  const ay = findMarkers('prior work (Smith et al., 2020; Doe and Roe 2019a) and Lee et al. (2018) showed');
  assert.deepEqual(ay.flatMap((m) => m.keys), ['Smith|2020', 'Doe|2019a', 'Lee|2018']);
  assert.equal(findMarkers('no citations here at all').length, 0);
});

test('resolveMarkers maps markers to bibliography entries', () => {
  const bib: BibEntry[] = [
    { key: '3', raw: 'X. Three. Paper three. 2001' },
    { key: 'ay0', raw: 'Smith, J., Jones, K. A great paper. 2020.', year: '2020' },
  ];
  const got = resolveMarkers(findMarkers('see [3] and (Smith et al., 2020)'), bib);
  assert.deepEqual(got.map((b) => b.key).sort(), ['3', 'ay0']);
});

test('splitSentences keeps "et al." inside sentences', () => {
  const s = splitSentences('Smith et al. proposed a method for clustering sentences [1]. Another sentence follows here with words [2].');
  assert.equal(s.length, 2);
});

test('extractCitationContexts keeps only sentences with resolvable citations', () => {
  const ctx = extractCitationContexts(work('W1'), {
    title: 't',
    body: 'Neural models improve translation of long sentences [1]. This sentence has no citation at all in it whatsoever.',
    bibliography: [{ key: '1', raw: 'Ref one' }],
  });
  assert.equal(ctx.length, 1);
  assert.equal(ctx[0].cited[0].raw, 'Ref one');
});

const vec = (...xs: number[]) => normalize(xs);

test('Ward clustering separates two well-separated groups', () => {
  const vs = [vec(1, 0.1, 0), vec(1, 0, 0.1), vec(0.9, 0.1, 0.1), vec(0, 1, 0.1), vec(0.1, 1, 0), vec(0, 0.9, 0.1)];
  const labels = cutTree(vs.length, agglomerate(vs), 2);
  assert.equal(new Set(labels.slice(0, 3)).size, 1);
  assert.equal(new Set(labels.slice(3)).size, 1);
  assert.notEqual(labels[0], labels[3]);
});

const ctx = (id: string): CitationContext => ({ id, text: `sentence ${id}`, sourceWork: work('S' + id), cited: [] });

test('clusterHierarchy builds at most three levels covering every context once at the leaves', () => {
  const n = 60;
  const vs = Array.from({ length: n }, (_, i) => vec(Math.cos(i), Math.sin(i), (i % 7) / 7, (i % 3) / 3));
  const contexts = vs.map((_, i) => ctx(String(i)));
  const root = clusterHierarchy(contexts, vs);
  let maxLevel = 0;
  const leaves: string[] = [];
  const walk = (t: typeof root) => {
    maxLevel = Math.max(maxLevel, t.level);
    if (!t.children.length) leaves.push(...t.contextIds);
    t.children.forEach(walk);
  };
  walk(root);
  assert.ok(maxLevel <= 3);
  assert.equal(leaves.length, n);
  assert.equal(new Set(leaves).size, n);
});

test('filterContexts keeps the most relevant and drops near-duplicates', () => {
  const clip = [vec(1, 0, 0)];
  const cs = [ctx('a'), ctx('b'), ctx('c')];
  const es = [vec(1, 0, 0), vec(1, 0, 0), vec(0, 1, 0)];
  const { relevant } = filterContexts(cs, es, clip);
  assert.equal(relevant[0].id, 'a');
  assert.ok(!relevant.some((c) => c.id === 'b'));
});

test('beliefPropagation ranks relevant, connected papers above unrelated ones', () => {
  const nodes = new Map([['S', work('S')], ['A', work('A')], ['B', work('B')]]);
  const ranked = beliefPropagation(
    { nodes, edges: [['A', 'S'], ['B', 'A']], seeds: new Set(['S']), hop: new Map() },
    { clip: vec(1, 0), nodes: new Map([['S', vec(1, 0)], ['A', vec(1, 0.2)], ['B', vec(0, 1)]]) },
  );
  assert.deepEqual(ranked.map((r) => r.work.id), ['A', 'B']);
});

test('assembleThreads attaches labels and merges duplicate siblings', () => {
  const emb = new Map([['1', vec(1, 0)], ['2', vec(1, 0.01)], ['3', vec(0, 1)]]);
  const root = {
    id: 't', level: 0, contextIds: ['1', '2', '3'],
    children: [
      { id: 't.1', level: 1, children: [], contextIds: ['1'] },
      { id: 't.2', level: 1, children: [], contextIds: ['2'] },
      { id: 't.3', level: 1, children: [], contextIds: ['3'] },
    ],
  };
  const out = assembleThreads(root, new Map([['t.1', 'One'], ['t.2', 'Two'], ['t.3', 'Three']]), emb);
  assert.equal(out.children.length, 2);
  assert.equal(out.children[0].label, 'One');
});

test('parseJsonLoose handles fenced output', () => {
  assert.deepEqual(parseJsonLoose('Here:\n```json\n{"t.1": "x"}\n```'), { 't.1': 'x' });
});

test('outline: insert, move, merge and reference extraction', () => {
  const c1 = { ...ctx('1'), cited: [{ key: '1', raw: 'Cited paper one 2020' }] };
  let o: OutlineNode = { id: 'root', kind: 'root', children: [] };
  o = insertAt(o, 'root', 'inside', [
    { id: 'a', kind: 'thread', label: 'A', children: [{ id: 'x', kind: 'context', context: c1, children: [] }] },
    { id: 'b', kind: 'thread', label: 'B', children: [] },
  ]);
  o = move(o, 'b', 'a', 'inside');
  assert.equal(o.children[0].children[1].id, 'b');
  assert.equal(move(o, 'a', 'b', 'inside'), o, 'cannot drop a node into its own descendant');
  o = insertAt(o, 'root', 'inside', [{ id: 'c', kind: 'thread', label: 'C', children: [] }]);
  o = merge(o, ['a', 'c']);
  assert.equal(o.children.length, 1);
  assert.equal(o.children[0].label, 'A / C');
  const refs = deriveReferences(o);
  assert.deepEqual(refs.map((r) => r.role).sort(), ['cited', 'source']);
});
