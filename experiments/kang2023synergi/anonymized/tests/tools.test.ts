import { describe, expect, it } from 'vitest';
import { Corpus } from '../server/corpus';
import { extractBoardDocs, extractTerms, openDocument, selectEvidence } from '../server/corpusTool';
import { parseJson } from '../server/llm';
import { communities, tool1_execute, tool2_execute, tool3_match, tool4_extract, tool5_compose, tool5_composeLabels, tool5_select } from '../server/pipeline';
import { seedCorpus } from '../server/seedCorpus';
import { phrases } from '../server/text';
import type { Highlight } from '../shared/types';

const corpus = new Corpus(seedCorpus);
const doc = corpus.docs.get('doc01')!.doc;
const text = 'The urban heat island effect is strongest in dense neighbourhoods with little vegetation';
const start = doc.text.indexOf(text);
const focus: Highlight[] = [{ id: 'h1', docId: 'doc01', docTitle: doc.title, start, end: start + text.length, text }];

describe('text', () => {
  it('does not build phrases across sentence boundaries', () => {
    expect(phrases('Stored heat. Heat waves').map((p) => p.key)).not.toContain('heat heat');
  });
});

describe('process 2 tools', () => {
  const r4 = extractTerms(corpus, focus);
  const r5 = tool1_execute(corpus, r4);
  const r6 = r5.nodes.map((n) => ({ id: n.id, weight: n.isQuery ? 1 : 0.5 }));
  const r7 = tool2_execute(corpus, r6);
  const r8 = tool3_match(corpus, focus, r7);
  const r9 = tool4_extract(corpus, r8);

  it('tool_6 extract finds corpus terms in the highlight', () => {
    expect(r4.map((t) => t.term)).toContain('urban heat island');
  });
  it('tool_1 execute builds a term graph containing the query terms', () => {
    expect(r5.nodes.filter((n) => n.isQuery).length).toBe(r4.length);
    expect(r5.edges.length).toBeGreaterThan(0);
  });
  it('tool_2 execute retrieves the heat documents first', () => {
    expect(r7[0].title).toMatch(/heat/i);
  });
  it('tool_3 match and tool_4 extract produce passages and concepts', () => {
    expect(r8.length).toBeGreaterThan(3);
    expect(r9.length).toBeGreaterThan(5);
  });
  it('tool_5 select and compose build a clustered map, labels attach', () => {
    const scores = r9.map((c, i) => ({ id: c.id, score: 1 - i / r9.length }));
    const { r11_topConcepts, r12_topScores } = tool5_select(r9, scores);
    const g = tool5_compose(corpus, r11_topConcepts, r12_topScores, focus);
    expect(g.nodes.length).toBe(r11_topConcepts.length);
    expect(g.clusters.flatMap((c) => c.nodeIds).sort()).toEqual(g.nodes.map((n) => n.id).sort());
    const labeled = tool5_composeLabels(g, g.clusters.map((c) => ({ cluster: c.cluster, label: `L${c.cluster}` })));
    expect(labeled.clusters.every((c) => c.label)).toBe(true);
  });
  it('communities splits two disconnected cliques', () => {
    const c = communities(['a', 'b', 'c', 'd'], [{ source: 'a', target: 'b', weight: 3 }, { source: 'c', target: 'd', weight: 3 }]);
    expect(c.get('a')).toBe(c.get('b'));
    expect(c.get('a')).not.toBe(c.get('c'));
  });
});

describe('tool_6 for processes 3–6', () => {
  it('selectEvidence returns sentences containing the concept', () => {
    const ev = selectEvidence(corpus, 'green roofs');
    expect(ev.length).toBeGreaterThan(1);
    expect(ev.every((e) => /green roof/i.test(e.snippet))).toBe(true);
  });
  it('extractBoardDocs reacts to links and renames (process 5 loop)', () => {
    const a = { nodes: [{ id: 'a', label: 'green roof' }, { id: 'b', label: 'pollinator' }], edges: [] };
    const linked = { ...a, edges: [{ source: 'a', target: 'b', weight: 1 }] };
    const ra = extractBoardDocs(corpus, a), rl = extractBoardDocs(corpus, linked);
    expect(rl[0].score).toBeGreaterThanOrEqual(ra[0].score);
    const renamed = { ...a, nodes: [{ id: 'a', label: 'wetland' }, a.nodes[1]] };
    expect(extractBoardDocs(corpus, renamed).map((d) => d.docId)).not.toEqual(ra.map((d) => d.docId));
  });
  it('openDocument returns the document', () => {
    expect(openDocument(corpus, 'doc02')?.title).toMatch(/Green roofs/);
  });
});

describe('llm', () => {
  it('parseJson tolerates fences and prose', () => {
    expect(parseJson('Sure:\n```json\n[{"id":"a","weight":0.5}]\n```')).toEqual([{ id: 'a', weight: 0.5 }]);
  });
});
