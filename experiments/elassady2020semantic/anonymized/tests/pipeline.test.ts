import { describe, expect, it } from 'vitest';
import { SAMPLE_DOCS, parseCsv } from '../src/data/sample';
import { applyClusterEdit, assignClusters, buildTrainingSet, relabel } from '../src/lib/cluster';
import { projectDocs, relayout } from '../src/lib/layout';
import { disagreement, makeSuggestions } from '../src/lib/suggest';
import { evaluateConcepts, expandConcepts, extractPhrases, highlightConcepts, weightedMatrix } from '../src/lib/text';
import { accuracy, docsAtNode, trainTree } from '../src/lib/tree';
import { validateConcepts } from '../server/concepts';
import type { Concept } from '../src/lib/types';

const concepts: Concept[] = [
  { id: 'c0', name: 'Battery', description: '', keywords: ['battery', 'charge', 'charging'] },
  { id: 'c1', name: 'Noise cancelling', description: '', keywords: ['noise cancelling', 'noise cancellation', 'anc'] },
  { id: 'c2', name: 'Sound', description: '', keywords: ['sound', 'bass', 'treble', 'vocals'] },
  { id: 'c3', name: 'Comfort', description: '', keywords: ['comfortable', 'ear cushion', 'clamp', 'ear pad'] },
  { id: 'c4', name: 'Connectivity', description: '', keywords: ['bluetooth', 'pairing', 'connection'] },
  { id: 'c5', name: 'Build', description: '', keywords: ['build', 'plastic', 'cracked', 'hinge'] },
  { id: 'c6', name: 'Calls', description: '', keywords: ['mic', 'microphone', 'call'] },
];
const docs = SAMPLE_DOCS;

describe('process 1', () => {
  it('runs end to end', () => {
    const r3 = extractPhrases(docs);
    expect(r3.length).toBeGreaterThan(10);
    expect(r3.some((p) => p.phrase === 'battery')).toBe(true);
    const r5 = expandConcepts(docs, concepts);
    expect(r5.scores).toHaveLength(docs.length);
    const r5b = { ...r5, weights: r5.weights.map((w, i) => (i === 6 ? 0 : w)) };
    const r6 = evaluateConcepts(r5b);
    expect(r6[0].coverage).toBeGreaterThan(0.1);
    const r7 = projectDocs(docs, weightedMatrix(r5b).X);
    expect(r7.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)).toBe(true);
    const r8 = assignClusters(docs, r5b, concepts);
    expect(r8.clusters.length).toBeGreaterThanOrEqual(3);
    expect(r8.clusters.reduce((s, c) => s + c.docIds.length, 0)).toBe(docs.length);
    const r9 = buildTrainingSet(docs, r5b, concepts, r8);
    expect(r9.featureNames).not.toContain('Calls');
    const r10 = trainTree(r9, { maxDepth: 4, minLeaf: 2 });
    expect(accuracy(r10, r9)).toBeGreaterThan(0.6);
    expect(docsAtNode(r10, 'n')).toHaveLength(docs.length);
  });
});

describe('processes 3, 4, 5, 6', () => {
  const r5 = expandConcepts(docs, concepts);
  const r8 = assignClusters(docs, r5, concepts);
  const r9 = buildTrainingSet(docs, r5, concepts, r8);
  const r10 = trainTree(r9, { maxDepth: 2, minLeaf: 2 });

  it('moves documents and creates clusters', () => {
    const moved = applyClusterEdit(r8, ['d1'], { kind: 'move', to: r8.clusters[1].id });
    expect(moved.clusters.find((c) => c.id === r8.clusters[1].id)!.docIds).toContain('d1');
    const fresh = applyClusterEdit(r8, ['d1', 'd2'], { kind: 'new' });
    expect(fresh.clusters.at(-1)!.docIds).toEqual(['d1', 'd2']);
  });

  it('suggests and accepting removes the suggestion', () => {
    const r19 = disagreement(r8, r10);
    const r20 = makeSuggestions(r8, r10, r19, new Set());
    if (!r20.length) return;
    const s = r20[0];
    const after = applyClusterEdit(r8, [s.docId], { kind: 'move', to: s.to });
    const again = makeSuggestions(after, r10, disagreement(after, r10), new Set());
    expect(again.find((x) => x.docId === s.docId)).toBeUndefined();
  });

  it('relayouts by an attribute', () => {
    const base = projectDocs(docs, weightedMatrix(r5).X);
    const r7b = relayout(docs, base, { kind: 'attr', attr: 'price' });
    const cheap = docs.findIndex((d) => d.attrs.price === 39);
    expect(r7b[cheap].x).toBeLessThan(0.05);
    expect(r7b[cheap].y).toBe(base[cheap].y);
  });

  it('retrains on relabelled data', () => {
    const edited = applyClusterEdit(r8, ['d1', 'd2', 'd3'], { kind: 'new' });
    const r9b = relabel(r9, edited);
    expect(r9b.y[0]).toBe(edited.clusters.at(-1)!.id);
    expect(trainTree(r9b, { maxDepth: 5, minLeaf: 1 })).toBeTruthy();
  });
});

describe('process 2 extract', () => {
  it('highlights concept keywords', () => {
    const hs = highlightConcepts(docs[4].text, concepts);
    expect(hs.map((h) => h.conceptId)).toEqual(expect.arrayContaining(['c0', 'c1']));
  });
});

describe('model output validation', () => {
  it('drops keywords that do not occur and duplicate concepts', () => {
    const out = validateConcepts(
      { concepts: [
        { name: 'Battery', description: 'x', keywords: ['battery', 'zzzz'] },
        { name: 'battery', description: 'dup', keywords: ['charge'] },
        { name: 'Sound', description: 'y', keywords: ['sound', 'battery'] },
        { name: 'Ghost', description: 'z', keywords: ['nothinghere'] },
      ] },
      docs.map((d) => d.text),
    );
    expect(out.map((c) => c.name)).toEqual(['Battery', 'Sound']);
    expect(out[0].keywords).toEqual(['battery']);
    expect(out[1].keywords).toEqual(['sound']);
  });
});

describe('csv', () => {
  it('parses text and numeric columns', () => {
    const d = parseCsv('text,score,tag\n"hello, world",3,a\nbye,4,b\n');
    expect(d).toHaveLength(2);
    expect(d[0].text).toBe('hello, world');
    expect(d[0].attrs).toEqual({ score: 3 });
  });
});
