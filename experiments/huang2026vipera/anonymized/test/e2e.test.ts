// Walks through every process with real model calls. Opt-in: requires `npm run server` and
//   E2E=1 npx vitest run test/e2e.test.ts
import { describe, expect, it } from 'vitest';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: any, init?: any) =>
  realFetch(typeof input === 'string' && input.startsWith('/') ? BASE + input : input, init)) as typeof fetch;

describe.skipIf(!process.env.E2E)('all processes against the live server', () => {
  it('runs P1–P8', { timeout: 900_000 }, async () => {
    const store = await import('../src/store');
    const p = await import('../src/pipelines');
    const S = store.getState;
    const errs = () => JSON.stringify(S().errors);

    await p.runP1('a chef in a kitchen', 3, 'haiku'); // P1
    expect(S().sets[0].images.length, errs()).toBeGreaterThan(0);
    const g1 = store.currentGraph(S())!;
    expect(g1.dimensions.length, errs()).toBeGreaterThan(0);
    console.log('P1 dims', g1.dimensions.map((d) => d.name));

    await p.runP2({ op: 'add_dimension', name: 'apparent gender', values: ['man', 'woman'] }); // P2
    expect(S().charts.length, errs()).toBe(1);

    await p.runP3Questions(); // P3
    expect(S().questions.length, errs()).toBeGreaterThan(0);
    await p.runP3Candidates(S().questions[0]);
    expect(S().candidates.every((c) => typeof c.score === 'number'), errs()).toBe(true);
    console.log('P3 accepted', S().accepted.map((c) => `${c.name} ${c.score}`));

    if (S().accepted.length) {
      await p.runP4(S().accepted[0]); // P4
      expect(S().charts.length, errs()).toBe(2);
    }

    await p.runP5Variants(); // P5
    expect(S().promptVariants.length, errs()).toBeGreaterThan(0);
    await p.runP5Generate(S().promptVariants[0]);
    expect(S().sets.length, errs()).toBe(2);
    expect(store.currentGraph(S())!.sets.length).toBe(2);

    // P6: direct edit, select images, analyse
    const dim = store.currentGraph(S())!.dimensions[0];
    p.editGraphDirectly({ op: 'add_values', dimensionId: dim.id, values: ['something else entirely'] });
    store.setState({ focusDimensionId: dim.id, subset: S().sets.flatMap((s) => s.images.map((i) => i.id)).slice(0, 3) });
    const before = S().charts.length;
    await p.runP6();
    expect(S().charts.length, errs()).toBe(before + 1);

    // P7
    const img = S().sets[0].images[0].id;
    p.correctLabel(dim.id, img, dim.values[0].name);
    expect(S().labels[dim.id][img].source).toBe('human');

    // P8
    store.setState({ reportSelection: [S().charts[0].id, img], note: 'the chef is mostly a man' });
    await p.runP8Expand();
    expect(S().expandedNote, errs()).toBeTruthy();
    const html = p.composeReportNow();
    expect(html).toContain('<figure class="chart">');
    console.log('charts', S().charts.map((c) => c.title));
  });
});
