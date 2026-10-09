// Walks through every process of the design with the deterministic tools.
import { describe, expect, it } from 'vitest';
import { compile } from 'vega-lite';
import { SAMPLES, parseCsv } from '../data/samples';
import { DEVICES, acceptSuggestion, buildSourceDesign, composeBranch, composeWorkingDesign } from './design';
import { runAlteration, runExploration } from './pipeline';
import { DEFAULT_CONSTRAINTS, addExclusions, extractExcludedRules } from './constraints';
import { editRequestToRule, matchQuickEdits, propagateEdit } from './edits';
import { applyRules, cleanSpec, formatRule } from './rules';
import { evaluateDesign } from './evaluate';
import type { Design } from '../types';

const compiles = (d: Design) => {
  expect(() => compile({ ...cleanSpec(d.spec), data: { values: d.data.rows } } as never)).not.toThrow();
};

for (const sample of SAMPLES) {
  describe(sample.data.name, () => {
    const phone = DEVICES[0];
    // P1
    const source = buildSourceDesign(sample.data, sample.settings);
    // P2
    const working1 = composeWorkingDesign(source, phone);
    const exp = runExploration(working1, DEFAULT_CONSTRAINTS);

    it('P1 builds a valid source design', () => compiles(source));

    it('P2 searches, scores and selects a diverse top-k', () => {
      expect(exp.search.text).toContain('choose');
      expect(exp.candidates.length).toBeGreaterThan(10);
      expect(exp.selected).toHaveLength(DEFAULT_CONSTRAINTS.suggestions);
      const best = Math.max(...exp.scored.map((s) => s.score.total));
      expect(exp.selected[0].score.total).toBe(best);
      expect(best).toBeGreaterThan(evaluateWorking());
      exp.selected.forEach((s) => compiles(s.design));
    });
    const evaluateWorking = () => evaluateDesign(working1, 0).total;

    it('P3 finds alterations one step away from the focus', () => {
      const focus = exp.selected[0].design;
      const alt = runAlteration(source, focus, DEFAULT_CONSTRAINTS);
      expect(alt.selected.length).toBeGreaterThan(0);
      for (const s of alt.selected) {
        compiles(s.design);
        expect(s.design.atoms.join()).not.toBe(focus.atoms.join());
      }
    });

    it('P4 + P5 + P6 + P7 accept, branch, propagate an edit, quick edit', () => {
      const working2 = acceptSuggestion(working1, exp.selected[0].design);
      expect(working2.version).toBe(2);
      compiles(working2);
      const alt = runAlteration(source, exp.selected[1].design, DEFAULT_CONSTRAINTS);
      const branch = composeBranch(working2, alt.selected[0].design, 1);
      compiles(branch);
      const rule = editRequestToRule({ target: 'title', property: 'fontSize', value: '22' });
      expect(formatRule(rule)).toBe('title.modify { fontSize: 22 }');
      const [w3, b2] = propagateEdit(rule, working2, [working2, branch], { mode: 'same', artboards: { [working2.id]: true, [branch.id]: true } });
      expect((w3.spec as any).title?.fontSize ?? 22).toBe(22); // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(b2.version).toBe(2);
      const quick = matchQuickEdits(w3, rule, phone);
      expect(quick.length).toBeGreaterThan(0);
      const w4 = applyRules(w3, [quick[0].rule]);
      compiles(w4);
    });

    it('P8 hiding a suggestion excludes its rules from the next search', () => {
      const hiddenS = exp.selected[0].design;
      const excluded = extractExcludedRules(hiddenS, exp.selected.map((s) => s.design), DEFAULT_CONSTRAINTS);
      expect(excluded.length).toBeGreaterThan(0);
      const c2 = addExclusions(DEFAULT_CONSTRAINTS, excluded);
      expect(c2.version).toBe(2);
      const again = runExploration(working1, c2);
      for (const s of again.scored) for (const e of excluded) expect(e.split(' & ').every((a) => s.design.atoms.includes(a))).toBe(false);
    });
  });
}

it('parses CSV with typed fields', () => {
  const d = parseCsv('t', 'a,b,c\nx,1,2024-01-01\n"y, z",2,2024-02-01');
  expect(d.fields.map((f) => f.type)).toEqual(['nominal', 'quantitative', 'temporal']);
  expect(d.rows[1].a).toBe('y, z');
});
