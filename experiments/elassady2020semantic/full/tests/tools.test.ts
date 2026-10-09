import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ConceptNode } from '../shared/types';
import { validateSeeds } from '../server/model/seedConcepts';
import { validateTopics } from '../server/model/topicModel';
import { allWords, applyEdit, buildHierarchy, EditError } from '../server/tools/concepts';
import { buildEmbeddings } from '../server/tools/embeddings';
import { expandConcepts } from '../server/tools/expand';
import { projectWords } from '../server/tools/projection';
import { evaluateQuality, nextRecommendation, recommend } from '../server/tools/recommender';
import { descriptorScores, documentKeywords, extractKeywords, indexDocuments, normalizeToken } from '../server/tools/text';
import { topicDocuments } from '../server/tools/topics';
import { weightKeywords } from '../server/tools/weights';

const docs = JSON.parse(fs.readFileSync('data/sample_corpus.json', 'utf8'));
const index = indexDocuments(docs);
const keywords = extractKeywords(index);
const { embeddings } = buildEmbeddings(index);
const seeds = [
  { name: 'Energy', seeds: ['solar', 'wind', 'grid', 'emission'] },
  { name: 'Health', seeds: ['patient', 'hospital', 'vaccine', 'therapy'] },
  { name: 'Sports', seeds: ['coach', 'league', 'player', 'season'] },
  { name: 'Space', seeds: ['rocket', 'orbit', 'satellite', 'telescope'] },
];
const concepts = expandConcepts(seeds, keywords, embeddings);
const words = [...new Set([...concepts.flatMap((c) => c.words.map((w) => w.word)), ...keywords.slice(0, 120).map((k) => k.word)])];
const scores = descriptorScores(index, words);
const hierarchy = buildHierarchy(concepts, embeddings, scores);

describe('tool_1 (text)', () => {
  it('normalises plurals', () => {
    expect(normalizeToken('patients')).toBe('patient');
    expect(normalizeToken('species')).toBe('species');
    expect(normalizeToken('buses')).toBe('bus');
    expect(normalizeToken('economics')).toBe('economics');
  });
  it('extracts descriptive keywords and scores them in [0,1]', () => {
    expect(keywords.length).toBeGreaterThan(100);
    expect(keywords.map((k) => k.word)).toContain('solar');
    for (const w of words) expect(scores[w]).toBeGreaterThanOrEqual(0), expect(scores[w]).toBeLessThanOrEqual(1);
  });
  it('extracts document keywords', () => {
    expect(documentKeywords(index, docs[0].id).length).toBeGreaterThan(3);
  });
});

describe('tool_2 expand', () => {
  it('keeps seeds and adds related words without overlaps', () => {
    const all = concepts.flatMap((c) => c.words.map((w) => w.word));
    expect(new Set(all).size).toBe(all.length);
    expect(concepts[0].words.map((w) => w.word)).toEqual(expect.arrayContaining(['solar', 'wind']));
    expect(concepts[0].words.length).toBeGreaterThan(4);
  });
});

describe('tool_3 projection', () => {
  it('positions every word, deterministically', () => {
    const a = projectWords(hierarchy, words, embeddings);
    const b = projectWords(hierarchy, words, embeddings);
    expect(Object.keys(a).length).toBe(words.length);
    expect(a).toEqual(b);
  });
  it('keeps concept words closer to their own concept than to others', () => {
    const pos = projectWords(hierarchy, words, embeddings);
    const tops = hierarchy.filter((n) => !n.parentId);
    const centre = (id: string) => {
      const ws = allWords(hierarchy, id);
      return { x: ws.reduce((s, w) => s + pos[w].x, 0) / ws.length, y: ws.reduce((s, w) => s + pos[w].y, 0) / ws.length };
    };
    const cs = new Map(tops.map((t) => [t.id, centre(t.id)]));
    let ok = 0;
    let total = 0;
    for (const t of tops)
      for (const w of allWords(hierarchy, t.id)) {
        const d = (c: { x: number; y: number }) => Math.hypot(pos[w].x - c.x, pos[w].y - c.y);
        const own = d(cs.get(t.id)!);
        total++;
        if ([...cs.entries()].every(([id, c]) => id === t.id || d(c) > own)) ok++;
      }
    expect(ok / total).toBeGreaterThan(0.9);
  });
});

describe('tool_4 edits', () => {
  const nodes: ConceptNode[] = [
    { id: 'c1', name: 'A', parentId: null, words: ['a1', 'a2', 'a3'], color: '' },
    { id: 'c2', name: 'B', parentId: null, words: ['b1', 'b2'], color: '' },
    { id: 'c3', name: 'B1', parentId: 'c2', words: ['b3', 'b4'], color: '' },
  ];
  it('reassigns words', () => {
    const out = applyEdit(nodes, { action: 'reassign', words: ['a1'], targetId: 'c2' }, {});
    expect(out.find((n) => n.id === 'c2')!.words).toContain('a1');
    expect(out.find((n) => n.id === 'c1')!.words).not.toContain('a1');
  });
  it('splits words into a sibling concept', () => {
    const out = applyEdit(nodes, { action: 'split', words: ['b3'] }, {});
    const n = out.find((x) => x.words.includes('b3'))!;
    expect(n.parentId).toBe('c2');
    expect(n.id).not.toBe('c3');
  });
  it('merges concepts', () => {
    const out = applyEdit(nodes, { action: 'merge', words: ['a1', 'b1'] }, {});
    expect(out.find((n) => n.id === 'c1')!.words).toEqual(expect.arrayContaining(['a1', 'a2', 'a3', 'b1', 'b2']));
    expect(out.find((n) => n.id === 'c2')).toBeUndefined();
    expect(out.find((n) => n.id === 'c3')!.parentId).toBe('c1');
  });
  it('promotes a sub-concept and demotes a concept', () => {
    const p = applyEdit(nodes, { action: 'promote', words: ['b3', 'b4'] }, {});
    expect(p.find((n) => n.id === 'c3')!.parentId).toBeNull();
    const d = applyEdit(nodes, { action: 'demote', words: ['a1', 'a2', 'a3'], targetId: 'c2' }, {});
    expect(d.find((n) => n.id === 'c1')!.parentId).toBe('c2');
  });
  it('removes words and prunes empty concepts', () => {
    const out = applyEdit(nodes, { action: 'remove', words: ['b3', 'b4'] }, {});
    expect(out.find((n) => n.id === 'c3')).toBeUndefined();
  });
  it('rejects invalid edits', () => {
    expect(() => applyEdit(nodes, { action: 'promote', words: ['a1', 'a2', 'a3'] }, {})).toThrow(EditError);
    expect(() => applyEdit(nodes, { action: 'demote', words: ['b1', 'b2'], targetId: 'c3' }, {})).toThrow(EditError);
  });
  it('weights concept words above unassigned keywords', () => {
    const w = weightKeywords(hierarchy, words, scores, embeddings);
    const inC = w.filter((x) => x.conceptId).map((x) => x.weight);
    const outC = w.filter((x) => !x.conceptId).map((x) => x.weight);
    expect(Math.min(...inC)).toBeGreaterThan(Math.max(...outC));
  });
});

describe('model output validation', () => {
  it('keeps only seeds from the keyword list, unique across concepts', () => {
    const out = validateSeeds(
      { concepts: [{ name: 'X', seeds: ['solar', 'Wind', 'notaword'] }, { name: 'Y', seeds: ['solar', 'patients', 'hospital'] }] },
      keywords,
      2,
    );
    expect(out[0].seeds).toEqual(['solar', 'wind']);
    expect(out[1].seeds).toEqual(['patient', 'hospital']);
  });
  it('repairs topic output: assigns every document to one leaf', () => {
    const wk = weightKeywords(hierarchy, words, scores, embeddings);
    const topics = validateTopics(
      {
        topics: [
          { id: 't1', label: 'Energy', parent: '', keywords: ['solar', 'wind'] },
          { id: 't2', label: 'Health', parent: '', keywords: ['patient', 'hospital'] },
          { id: 't2.1', label: 'Vaccines', parent: 't2', keywords: ['vaccine'] },
          { id: 't2.2', label: 'Hospitals', parent: 't2', keywords: ['hospital', 'doctor'] },
        ],
        assignments: docs.slice(0, 80).map((d: { id: string }, i: number) => ({ doc: d.id, topic: i % 2 ? 't1' : 't2' })),
      },
      docs,
      wk,
      index,
    );
    const assigned = topics.flatMap((t) => t.docIds);
    expect(new Set(assigned).size).toBe(docs.length);
    expect(assigned.length).toBe(docs.length);
    expect(topics.find((t) => t.id === 't2')!.docIds.length).toBe(0); // non-leaf holds no docs directly
    expect(topicDocuments(topics, 't2').length).toBeGreaterThan(0);
  });
});

describe('tool_5 recommender', () => {
  it('recommends a misplaced word move and selects a region', () => {
    // plant a sports word in the energy concept
    const broken = applyEdit(hierarchy, { action: 'reassign', words: ['coach'], targetId: hierarchy[0].id }, scores);
    const ctx = { nodes: broken, topics: [], emb: embeddings, scores, index };
    const ev = evaluateQuality(ctx);
    const recs = recommend(ctx, ev);
    const move = recs.find((r) => r.edit.action === 'reassign' && r.edit.words.includes('coach'));
    expect(move).toBeDefined();
    const pos = projectWords(broken, words, embeddings);
    const next = nextRecommendation(recs, new Set(), broken, pos);
    expect(next.recommendation).not.toBeNull();
    expect(next.targetRegion).not.toBeNull();
    const skipped = nextRecommendation(recs, new Set([recs[0].id]), broken, pos);
    expect(skipped.recommendation?.id).not.toBe(recs[0].id);
  });
});
