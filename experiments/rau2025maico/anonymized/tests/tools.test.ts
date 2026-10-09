import { describe, expect, it } from 'vitest';
import { normalizeVariants } from '../shared/normalize.ts';
import { extractFeatures } from '../shared/features.ts';
import { matchVariants } from '../shared/similarity.ts';
import { project } from '../shared/projection.ts';
import { assignGroups, groupStats } from '../shared/grouping.ts';
import { composeVariants } from '../shared/compose.ts';
import { extractStatements, layoutGraph, matchStatements } from '../shared/statements.ts';
import { applyEdit } from '../shared/bulkEdit.ts';
import { runPrograms } from '../server/execute.ts';
import { buildGeneratePrompt } from '../server/generate.ts';
import { extractJson } from '../server/model.ts';

const seed = `function slugify(t) {\n  return t.toLowerCase().replace(/[^a-z0-9]+/g, '-');\n}`;
const raw = [
  '```js\nfunction slugify(t) {\n  const s = t.toLowerCase();\n  const r = s.replace(/\\s+/g, "-");\n  return r;\n}\n```',
  'function slugify(t) {\n  let out = "";\n  for (const c of t) out += /[a-z]/i.test(c) ? c.toLowerCase() : "-";\n  return out;\n}',
  'function slugify(t) {\n  const s = t.toLowerCase();\n  const parts = s.split(" ");\n  return parts.join("-");\n}',
  'function slugify(t) {\n  const s = t.toLowerCase();\n  const parts = s.split(" ");\n  return parts.join("-");\n}', // duplicate
  'function other(t) { return t; }',
  'function slugify( {',
];

describe('P1 normalize', () => {
  it('strips fences, removes duplicates, flags bad variants', () => {
    const v = normalizeVariants(raw, seed, 1);
    expect(v).toHaveLength(5);
    expect(v[0].code.startsWith('function')).toBe(true);
    expect(v.filter((x) => x.parseError)).toHaveLength(2);
  });
});

describe('P2–P5 tools', () => {
  const variants = normalizeVariants(raw, seed, 1).filter((v) => !v.parseError);
  const table = matchVariants(variants, seed);

  it('extracts features and similarities, projects to 2D', () => {
    const f = extractFeatures(variants);
    expect(f[1].loops).toBeGreaterThan(0);
    expect(f[0].usesRegex).toBe(true);
    expect(table.rows).toHaveLength(3);
    const pts = project(variants.map((v) => v.id), table);
    expect(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });

  it('assigns groups and summarizes them', () => {
    const labels = assignGroups(variants, table, { method: 'medoids', k: 2, threshold: 0.5, feature: 'usesRegex' });
    expect(new Set(Object.values(labels)).size).toBe(2);
    const t = assignGroups(variants, table, { method: 'threshold', k: 2, threshold: 0, feature: 'usesRegex' });
    expect(new Set(Object.values(t)).size).toBe(1);
    const stats = groupStats(variants, labels, ['C1'], table.simToSeed);
    expect(stats[0].size).toBeGreaterThan(0);
  });

  it('composes crossover children and builds the statement graph', () => {
    const composed = composeVariants(variants);
    expect(composed.length).toBeGreaterThan(variants.length);
    const rows = extractStatements(composed);
    const { matches, graph } = matchStatements(rows);
    expect(matches.length).toBeLessThan(rows.length);
    expect(graph.edges.length).toBeGreaterThan(0);
    expect(layoutGraph(graph, matches)).toHaveLength(graph.nodes.length);
  });

  it('bulk-edits the collection', () => {
    const { variants: out, changed } = applyEdit(variants, { find: 'toLowerCase', replace: 'toLocaleLowerCase', regex: false, scope: 'all' });
    expect(changed.length).toBe(3);
    expect(out[0].code).toContain('toLocaleLowerCase');
  });

  it('executes programs with a timeout', () => {
    const runs = runPrograms(
      [
        { id: 'a', code: seed },
        { id: 'b', code: 'function slugify(t) { while (true) {} }' },
      ],
      [['Hello World']],
    );
    expect(runs[0].results[0].output).toBe('"hello-world"');
    expect(runs[1].results[0].error).toMatch(/timed out/);
  });
});

describe('model step helpers', () => {
  it('builds a prompt from r1 + r2 only and parses JSON replies', () => {
    const p = buildGeneratePrompt(seed, { instruction: 'be creative', count: 3, examples: [['x']] });
    expect(p).toContain('slugify');
    expect(p).toContain('exactly 3');
    expect(extractJson('Sure:\n```json\n{"variants":["a"]}\n```')).toEqual({ variants: ['a'] });
  });
});
