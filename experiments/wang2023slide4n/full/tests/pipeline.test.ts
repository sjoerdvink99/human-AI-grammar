import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeAll } from 'vitest';
import { parseIpynb } from '../shared/ipynb';
import { analyzeCode, extractCellFeatures } from '../server/tools/features';
import { computeCellRelevance } from '../server/tools/relevance';
import { composeCodeGroups } from '../server/tools/grouping';
import { extractMarkdownTitle, matchTemplateTitles } from '../server/tools/templates';
import { refreshLinkedSlide } from '../server/tools/refresh';
import { generateSlide } from '../server/pipeline/generate';
import { validateBullets, validateTitle } from '../server/pipeline/models';
import { instantiateTemplate, SLIDE_TEMPLATES } from '../shared/templates';
import type { PipelineEvent } from '../shared/types';

beforeAll(() => {
  process.env.MOCK_MODEL = '1';
});

const nb = parseIpynb(JSON.parse(readFileSync('samples/housing_analysis.ipynb', 'utf8')), 'sample');

describe('process 1: features and relevance', () => {
  it('extracts defined and used identifiers', () => {
    const f = analyzeCode("df = pd.read_csv('x.csv')\ndf['a'] = df['b'] * 2\nfor i, row in df.iterrows():\n    print(row, k)");
    expect(f.defined).toEqual(expect.arrayContaining(['df', 'i', 'row']));
    expect(f.used).toEqual(expect.arrayContaining(['pd', 'df', 'k']));
    expect(f.used).not.toContain('x');
    expect(f.calls).toContain('.read_csv');
  });
  it('links cells through shared identifiers', () => {
    const rel = computeCellRelevance(nb.cells, extractCellFeatures(nb.cells));
    const e = rel.edges.find((x) => x.source === 'c13' && x.target === 'c14');
    expect(e?.identifiers).toEqual(expect.arrayContaining(['X_train', 'y_train', 'X_test', 'y_test']));
    expect(rel.edges.some((x) => x.kind === 'describes' && x.source === 'c12' && x.target === 'c13')).toBe(true);
  });
});

describe('process 2: tool steps', () => {
  it('matches template titles and markdown title', () => {
    const t = matchTemplateTitles([nb.cells.find((c) => c.id === 'c14')!.source], { topic: '', mergeCells: true, detail: 'standard' });
    expect(t.some((x) => /Training/.test(x))).toBe(true);
    expect(extractMarkdownTitle(['## Modelling\nA random forest…'])).toBe('Modelling');
  });
  it('merges related cells only when merging is on', () => {
    const rel = computeCellRelevance(nb.cells, extractCellFeatures(nb.cells));
    const sel = ['c13', 'c14', 'c15'].map((id) => ({ cellId: id, index: nb.cells.findIndex((c) => c.id === id), code: '' }));
    expect(composeCodeGroups(sel, rel, { topic: '', mergeCells: true, detail: 'standard' })).toHaveLength(1);
    expect(composeCodeGroups(sel, rel, { topic: '', mergeCells: false, detail: 'standard' })).toHaveLength(3);
  });
  it('validates generative outputs', () => {
    expect(validateTitle('"A title."')).toBe('A title');
    expect(() => validateTitle('')).toThrow();
    const g = [{ id: 'g1', cellIds: ['a'], code: '', bulletBudget: 2 }];
    expect(validateBullets({ groups: [{ groupId: 'g1', bullets: ['- one', 'two', 'three'] }] }, g)[0].bullets).toEqual(['one', 'two']);
    expect(() => validateBullets({ groups: [] }, g)).toThrow();
  });
  it('runs the whole pipeline and renders a linked slide', async () => {
    const rel = computeCellRelevance(nb.cells, extractCellFeatures(nb.cells));
    const events: PipelineEvent[] = [];
    const { slide, titleCandidates } = await generateSlide(nb, rel, { cellIds: ['c12', 'c13', 'c14', 'c15'] }, { topic: 'house price model', mergeCells: true, detail: 'standard' }, (e) => events.push(e));
    expect(events.filter((e) => e.status === 'done').map((e) => e.step)).toHaveLength(11); // the 11 machine steps after [human specify]
    expect(titleCandidates.map((t) => t.source)).toEqual(expect.arrayContaining(['markdown', 'gnn', 't5', 'template']));
    expect(slide.elements.some((e) => e.type === 'output' && e.output.kind === 'image')).toBe(true);
    expect(slide.elements.some((e) => e.type === 'text' && /MAE: 21.4/.test(e.text))).toBe(true);
    expect(slide.link?.cellSelection.cellIds).toContain('c14');
  });
});

describe('process 4: templates', () => {
  it('has five templates that instantiate', () => {
    expect(SLIDE_TEMPLATES).toHaveLength(5);
    for (const t of SLIDE_TEMPLATES) expect(instantiateTemplate(t.id).elements.length).toBe(t.regions.length);
  });
});

describe('process 5: refresh a linked slide', () => {
  it('propagates renames and changed numbers, keeps layout', async () => {
    const rel = computeCellRelevance(nb.cells, extractCellFeatures(nb.cells));
    const { slide } = await generateSlide(nb, rel, { cellIds: ['c14'] }, { topic: '', mergeCells: true, detail: 'brief' }, () => {});
    const edited = { ...slide, elements: slide.elements.map((e) => (e.type === 'bullets' ? { ...e, bullets: ['The model reaches MAE 21.4', 'predictions are compared'] } : e)) };
    const nb2 = {
      ...nb,
      cells: nb.cells.map((c) =>
        c.id === 'c14'
          ? { ...c, source: c.source.replace(/predictions/g, 'preds'), outputs: [{ kind: 'text' as const, text: 'MAE: 19.8\nR2: 0.87\n' }] }
          : c,
      ),
    };
    const r = refreshLinkedSlide(nb2, edited, slide.link!.cellSelection);
    const bullets = r.slide.elements.find((e) => e.type === 'bullets');
    expect(bullets && bullets.type === 'bullets' && bullets.bullets[0]).toBe('The model reaches MAE 19.8');
    expect(bullets && bullets.type === 'bullets' && bullets.bullets[1]).toBe('preds are compared');
    expect(r.slide.version).toBe(slide.version + 1);
  });
});
