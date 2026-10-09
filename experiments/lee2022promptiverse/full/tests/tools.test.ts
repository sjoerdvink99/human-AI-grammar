import { describe, expect, it } from 'vitest';
import { splitSentences, sentencesContaining } from '../shared/text';
import { addEntity, addRelation, composeInitialGraph, matchEntitySuggestions, matchRelatedEntities, removeNode } from '../shared/tool1';
import { runScaffoldingPipeline, traverseGraph } from '../shared/tool2';
import { validateExtraction } from '../server/model1Extract';
import { validateClasses } from '../server/model2Classify';
import type { CandidateEntity } from '../shared/types';

const T = `Photosynthesis takes place in the chloroplast. The chloroplast contains chlorophyll. Chlorophyll absorbs light energy. Glucose is used for cellular respiration. The thylakoid is part of the chloroplast.`;
const S = splitSentences(T);
const cand = (label: string): CandidateEntity => ({ id: label.replace(/ /g, '_'), label, sentences: sentencesContaining(label, S) });

describe('tool_1', () => {
  it('composes the initial graph from highlighted entities', () => {
    const g = composeInitialGraph(T, ['photosynthesis', 'chloroplast', 'chloroplast']);
    expect(g.nodes.map((n) => n.label)).toEqual(['photosynthesis', 'chloroplast']);
    expect(g.nodes[1].sentences).toEqual([0, 1, 4]);
  });

  it('suggests candidates from the same sentences as annotated entities', () => {
    const g = composeInitialGraph(T, ['chloroplast']);
    const sugg = matchEntitySuggestions([cand('chlorophyll'), cand('glucose'), cand('thylakoid'), cand('chloroplast')], g);
    expect(sugg.map((s) => s.label).sort()).toEqual(['chlorophyll', 'thylakoid']);
    const g2 = addEntity(g, sugg[0]);
    expect(matchEntitySuggestions([cand('chlorophyll'), cand('thylakoid')], g2)).toHaveLength(1);
  });

  it('recommends related entities and excludes connected ones', () => {
    let g = composeInitialGraph(T, ['chloroplast', 'chlorophyll', 'glucose', 'photosynthesis']);
    const cands = ['chloroplast', 'chlorophyll', 'glucose', 'photosynthesis'].map(cand);
    const rel = { links: [{ source: 'glucose', target: 'chloroplast' }] };
    const r = matchRelatedEntities(g, cands, rel, 'chloroplast');
    expect(r.map((x) => x.nodeId)).toEqual(['glucose', 'chlorophyll', 'photosynthesis']);
    g = addRelation(g, { source: 'chlorophyll', target: 'chloroplast' }, 'part_of');
    expect(matchRelatedEntities(g, cands, rel, 'chloroplast').map((x) => x.nodeId)).not.toContain('chlorophyll');
    expect(removeNode(g, 'chloroplast').edges).toHaveLength(0);
  });
});

describe('tool_2', () => {
  let g = composeInitialGraph(T, ['thylakoid', 'chloroplast', 'plant cell', 'chlorophyll', 'photosynthesis']);
  g = addRelation(g, { source: 'thylakoid', target: 'chloroplast' }, 'part_of');
  g = addRelation(g, { source: 'chloroplast', target: 'plant_cell' }, 'part_of');
  g = addRelation(g, { source: 'chlorophyll', target: 'chloroplast' }, 'part_of');
  g = addRelation(g, { source: 'chlorophyll', target: 'photosynthesis' }, 'causes');

  it('assigns learning patterns to traversal paths', () => {
    const paths = traverseGraph(g);
    const patterns = paths.map((p) => p.pattern);
    expect(patterns).toContain('superordinate');
    expect(patterns).toContain('combinatorial');
    expect(patterns).toContain('correlative');
    const chain = paths.find((p) => p.pivot === 'chloroplast' && p.pattern === 'superordinate' && p.triplets[0].head === 'thylakoid');
    expect(chain?.triplets[1].tail).toBe('plant cell');
  });

  it('builds coherent dyads and multi-turn scaffolds', () => {
    const r = runScaffoldingPipeline(g);
    for (const d of r.promptDyads) {
      const p = r.traversalPaths.find((x) => x.id === d.pathId)!;
      expect(d.first.answer).toBe(p.pivot); // first question elicits the pivot
    }
    expect(r.scaffoldingPrompts.length).toBeGreaterThan(r.traversalPaths.length);
    expect(r.scaffoldingPrompts.every((s) => s.turns.length === 4)).toBe(true);
  });
});

describe('model output validation', () => {
  it('keeps only entities that occur in the transcript', () => {
    const r = validateExtraction(T, { entities: ['chloroplast', 'mitochondria', 'Chlorophyll', 5], relations: [['chloroplast', 'chlorophyll'], ['chloroplast', 'mitochondria']] });
    expect(r.candidateEntities.map((c) => c.label)).toEqual(['chloroplast', 'Chlorophyll']);
    expect(r.candidateRelations.links).toHaveLength(1);
  });

  it('returns exactly three valid relation classes', () => {
    const r = validateClasses([{ relation: 'part_of', score: 0.7 }, { relation: 'bogus', score: 0.2 }, { relation: 'part_of', score: 0.1 }]);
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({ relation: 'part_of', score: 0.7 });
  });
});
