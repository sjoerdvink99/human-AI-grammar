import { describe, expect, it } from 'vitest';
import clingo from 'clingo-wasm';
import { SAMPLE_DATASETS } from '../src/data/samples';
import { defaultSettings, settingsToDesign } from '../src/authoring/settings';
import { composeWorkingDesign } from '../src/authoring/artboards';
import { DEVICE_PRESETS } from '../src/data/devices';
import { runAlteration, runExploration } from '../src/recommender/pipeline';
import type { Solver } from '../src/recommender/solver';
import { DEFAULT_CONSTRAINTS } from '../src/state/store';
import { extractUniqueRules, addExclusion } from '../src/recommender/hide';
import { matchQuickEdits } from '../src/recommender/quickEdits';
import { editRequestToRule } from '../src/authoring/edits';
import { applyRule } from '../src/grammar/compile';
import { toVegaLite } from '../src/render/toVegaLite';
import { compile } from 'vega-lite';

const nodeSolver: Solver = async (program, maxModels = 0) => {
  const r: any = await clingo.run(program, maxModels);
  if (r.Result === 'ERROR') throw new Error(r.Error);
  return {
    satisfiable: r.Result !== 'UNSATISFIABLE',
    answerSets: (r.Call ?? []).flatMap((c: any) => c.Witnesses ?? []).map((w: any) => w.Value),
    time: r.Time?.Total ?? 0,
  };
};

const data = SAMPLE_DATASETS[0];
const settings = { ...defaultSettings(data), annotations: [{ text: 'Iceland: almost all renewable', x: 'Iceland' }] };
const source = settingsToDesign(settings, data);
const phone = DEVICE_PRESETS.find((d) => d.name === 'Phone (portrait)')!;
const working = composeWorkingDesign(source, phone);

describe('process 1', () => {
  it('builds a valid vega-lite spec', () => {
    expect(source.annotations).toHaveLength(1);
    expect(source.annotations[0].y).toBeCloseTo(85.2);
    expect(() => compile(toVegaLite(source, data) as any)).not.toThrow();
  });
});

describe('process 2–3, 8', () => {
  it('explores, ranks, and respects device constraints', async () => {
    const r = await runExploration(source, working, data, phone, DEFAULT_CONSTRAINTS, nodeSolver);
    expect(r.trace.answerSets.length).toBeGreaterThan(5);
    expect(r.suggestions.length).toBe(6);
    // crowded 20-category axis on a phone must be resolved
    for (const s of r.suggestions) {
      expect(s.atoms.some((a) => /transpose|topn|rotate_labels/.test(a))).toBe(true);
      expect(() => compile(toVegaLite(s.design, data) as any)).not.toThrow();
    }
    const scores = r.suggestions.map((s) => s.score.total);
    expect(scores[0]).toBe(Math.max(...scores));

    // process 8: hide the top suggestion, its unique transformations disappear from the next search
    const entry = extractUniqueRules(r.suggestions[0], r.suggestions);
    const c2 = addExclusion(DEFAULT_CONSTRAINTS, entry);
    const r2 = await runExploration(source, working, data, phone, c2, nodeSolver);
    for (const s of r2.suggestions) {
      if (entry.kind === 'single') for (const a of entry.atoms) expect(s.atoms).not.toContain(a);
      else expect(s.atoms.slice().sort()).not.toEqual(entry.atoms.slice().sort());
    }

    // process 3: alterations of a focus, then more without repeats
    const focus = r.suggestions[0];
    const a1 = await runAlteration(source, focus, [], data, phone, DEFAULT_CONSTRAINTS, nodeSolver);
    expect(a1.suggestions.length).toBeGreaterThan(0);
    for (const s of a1.suggestions) for (const f of focus.atoms) expect(s.atoms).not.toContain(f);
    const a2 = await runAlteration(source, focus, a1.suggestions.map((s) => s.atoms), data, phone, DEFAULT_CONSTRAINTS, nodeSolver);
    const seen = new Set(a1.suggestions.map((s) => s.atoms.join()));
    for (const s of a2.suggestions) expect(seen.has(s.atoms.join())).toBe(false);
  });
});

describe('process 6–7', () => {
  it('translates an annotation drag into a rule and suggests dropping the connector', () => {
    const rule = editRequestToRule({ target: 'annotation#a1', property: 'offset', value: { dx: -60, dy: 20 } });
    expect(rule).toEqual({ specifier: 'annotation#a1', action: 'reposition', option: { dx: -60, dy: 20 } });
    const d2 = applyRule(working, rule);
    expect(d2.annotations[0].dx).toBe(-60);
    const qe = matchQuickEdits(rule, d2, phone, data);
    expect(qe.map((q) => q.rule.specifier)).toContain('annotation#a1.connector');
    const d3 = applyRule(d2, qe.find((q) => q.rule.specifier.endsWith('connector'))!.rule);
    expect(d3.annotations[0].connector).toBe(false);
  });
});
