import { describe, expect, it } from 'vitest';
import { addEntity, addRelation, composeGraph, matchEntitySuggestions, matchRelatedEntities } from './tool1.ts';
import { composeDyads, composeScaffolding, generatePrompt, generateSinglePrompts, selectTraversalPaths } from './tool2.ts';
import type { CandidateEntity, CandidateGraph } from '../types.ts';
import { extractJson } from '../../server/model.ts';

const C: CandidateEntity[] = [
  { id: 'photosynthesis', name: 'Photosynthesis', description: 'Plants turn light energy into chemical energy', quote: '' },
  { id: 'chloroplast', name: 'Chloroplast', description: 'Organelle where photosynthesis happens', quote: '' },
  { id: 'chlorophyll', name: 'Chlorophyll', description: 'Green pigment in the chloroplast that absorbs light', quote: '' },
  { id: 'starch', name: 'Starch', description: 'Storage form of glucose', quote: '' },
];
const CR: CandidateGraph = { edges: [{ source: 'chloroplast', target: 'chlorophyll', label: 'contains', evidence: '' }] };
const T = 'Photosynthesis happens in the chloroplast. The chloroplast contains chlorophyll. Starch is stored.';

describe('tool_1', () => {
  it('composes a graph from the initial entities', () => {
    const kg = composeGraph(C, ['photosynthesis', 'chloroplast']);
    expect(kg.nodes.map((n) => n.id)).toEqual(['photosynthesis', 'chloroplast']);
    expect(kg.edges).toEqual([]);
  });
  it('suggests only entities not in the graph, overlapping ones first', () => {
    const kg = composeGraph(C, ['photosynthesis']);
    const s = matchEntitySuggestions(C, kg);
    expect(s.map((x) => x.candidateId)).not.toContain('photosynthesis');
    expect(s[0].candidateId).toBe('chloroplast');
  });
  it('adds an entity once', () => {
    const kg = addEntity(addEntity(composeGraph(C, []), C[3]), C[3]);
    expect(kg.nodes).toHaveLength(1);
  });
  it('ranks related entities by candidate relations and co-occurrence and excludes linked ones', () => {
    let kg = composeGraph(C, ['photosynthesis', 'chloroplast', 'chlorophyll', 'starch']);
    const r = matchRelatedEntities('chloroplast', kg, CR, T);
    expect(r[0].nodeId).toBe('chlorophyll');
    kg = addRelation(kg, { source: 'chloroplast', target: 'chlorophyll' }, 'part-of', 'p');
    expect(matchRelatedEntities('chloroplast', kg, CR, T).map((x) => x.nodeId)).not.toContain('chlorophyll');
  });
});

describe('tool_2', () => {
  it('generates template prompts', () => {
    expect(generatePrompt('A', 'B', 'causes')).toBe('How does A lead to B?');
  });
  it('builds paths, singles, dyads and scaffolding', () => {
    let kg = composeGraph(C, ['photosynthesis', 'chloroplast', 'chlorophyll', 'starch']);
    kg = addRelation(kg, { source: 'chlorophyll', target: 'chloroplast' }, 'part-of', '');
    kg = addRelation(kg, { source: 'chloroplast', target: 'photosynthesis' }, 'enables', 'Custom prompt?');
    kg = addRelation(kg, { source: 'photosynthesis', target: 'starch' }, 'causes', '');
    const paths = selectTraversalPaths(kg);
    expect(paths).toHaveLength(1);
    expect(paths[0].nodeIds).toEqual(['chlorophyll', 'chloroplast', 'photosynthesis', 'starch']);
    const singles = generateSinglePrompts(kg, paths);
    expect(singles.map((s) => s.text)).toContain('Custom prompt?');
    const dyads = composeDyads(paths, singles);
    expect(dyads).toHaveLength(2);
    const sc = composeScaffolding(kg, paths, dyads);
    expect(sc).toHaveLength(1);
    expect(sc[0].steps).toHaveLength(4);
  });
  it('handles cycles', () => {
    let kg = composeGraph(C, ['photosynthesis', 'chloroplast']);
    kg = addRelation(kg, { source: 'photosynthesis', target: 'chloroplast' }, 'requires', '');
    kg = addRelation(kg, { source: 'chloroplast', target: 'photosynthesis' }, 'enables', '');
    expect(selectTraversalPaths(kg).length).toBeGreaterThan(0);
  });
});

describe('model output parsing', () => {
  it('extracts fenced JSON', () => {
    expect(extractJson('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
