/**
 * One walkthrough of all six processes against the real store and the real tool implementations.
 *
 * Only two things are substituted: the HTTP hop (the API client calls the server functions in
 * process) and the model reply (a recorded one, so the test costs nothing). Every transformation of
 * the design has to appear in the process trace for this to pass.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

const recordedModelReply = JSON.stringify({
  routes: [
    {
      confidence: 0.91,
      rationale: 'disconnect the amide bond',
      steps: [
        {
          product: 'O=C(Cc1ccccc1)NC1CCCCC1',
          reaction_name: 'amide coupling',
          reactants: ['OC(=O)Cc1ccccc1', 'NC1CCCCC1'],
          conditions: 'EDC, HOBt, DMF',
        },
      ],
    },
    {
      confidence: 0.64,
      rationale: 'via the acid chloride',
      steps: [
        {
          product: 'O=C(Cc1ccccc1)NC1CCCCC1',
          reaction_name: 'Schotten-Baumann acylation',
          reactants: ['O=C(Cl)Cc1ccccc1', 'NC1CCCCC1'],
          conditions: 'aq. NaOH, 0 °C',
        },
        {
          product: 'O=C(Cl)Cc1ccccc1',
          reaction_name: 'acid chloride formation',
          reactants: ['OC(=O)Cc1ccccc1'],
          conditions: 'SOCl2',
        },
      ],
    },
  ],
});

vi.mock('../server/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/provider')>();
  return { ...actual, callModel: vi.fn(async () => ({ text: recordedModelReply, model: 'test' })) };
});

// The API client talks to the server functions directly instead of over HTTP.
vi.mock('../src/api', async () => {
  const { assessMolecule, selectHighestConfidence } = await import('../server/tools/allocation');
  const { generateAiRoutes } = await import('../server/model/routePlanner');
  const { recommendRevisions } = await import('../server/tools/revision');
  const { canonicalize } = await import('../server/tools/cheminformatics');
  const { matchAvailability } = await import('../server/tools/availability');
  return {
    assess: (smiles: string, name?: string) => assessMolecule(smiles, name),
    requestAiRoutes: async (args: any) => {
      const result = await generateAiRoutes(args);
      return { ...result, selectedRouteId: selectHighestConfidence(result.ai_routes_1)?.id ?? null };
    },
    requestRevisions: (args: any) =>
      recommendRevisions(args.route, args.problematicMolecules, args.rankingPreferences),
    validateStructures: async (list: string[]) => ({
      results: await Promise.all(
        list.map(async (input) => {
          try {
            const canonicalSmiles = await canonicalize(input);
            const { availability_1, entry } = await matchAvailability(input);
            return { input, valid: true, canonicalSmiles, availability_1, catalogName: entry?.name };
          } catch (err) {
            return { input, valid: false, error: (err as Error).message };
          }
        }),
      ),
    }),
    depictUrl: (smiles: string) => `/api/depict?smiles=${encodeURIComponent(smiles)}`,
  };
});

beforeAll(() => {
  const data = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
});

const { store } = await import('../src/state/store');
const { leaves, stepCount } = await import('../shared/route');

describe('a walkthrough of every process', () => {
  it('reaches every transformation of the design', async () => {
    store.reset();

    // ---------------------------------------------------------------- process 1
    await store.submitProduct('O=C(Cc1ccccc1)NC1CCCCC1', 'test amide');
    let state = store.getState();
    expect(state.assessment?.availability_1).toBe('unavailable');
    expect(state.assessment?.ai_eligibility_1).toBe('eligible');
    expect(state.routeHistory).toHaveLength(1);
    const targetId = state.routeHistory[0].root.id;

    // ---------------------------------------------------------------- process 6
    store.updateConstraints({
      maxSteps: 2,
      maxReactantsPerStep: 2,
      requirePurchasableLeaves: false,
      avoidReactionClasses: ['organometallic'],
      preferredReactionClasses: ['amide coupling'],
      notes: 'keep the cyclohexyl ring intact',
    });
    expect(store.getState().constraintsVersion).toBe(2);

    // ---------------------------------------------------------------- process 2
    await store.generateAiRoutes(targetId);
    state = store.getState();
    expect(state.modelError).toBeUndefined();
    expect(state.ai_routes_1).toHaveLength(2);
    expect(state.route_confidences_1).toEqual([0.91, 0.64]);
    expect(state.selectedAiRouteId).toBe('ai_route_1');
    expect(store.currentRoute()!.version).toBe('route_2');
    expect(stepCount(store.currentRoute()!)).toBe(1);
    // Process 1 ran again on the new open molecules.
    expect(Object.keys(state.nodeAssessments).length).toBeGreaterThan(1);

    // ---------------------------------------------------------------- process 4
    await store.selectAlternativeRoute('ai_route_2');
    state = store.getState();
    expect(store.currentRoute()!.version).toBe('route_3');
    expect(stepCount(store.currentRoute()!)).toBe(2);
    // The earlier version is still there to compare against.
    expect(state.routeHistory.map((r) => r.version)).toEqual(['route_1', 'route_2', 'route_3']);

    // ---------------------------------------------------------------- process 3
    const amine = leaves(store.currentRoute()!.root).find((n) => n.smiles === 'NC1CCCCC1')!;
    await store.applyManualDeconstruction({
      targetNodeId: amine.id,
      productSmiles: amine.smiles,
      reactionName: 'reductive amination',
      conditions: 'NaBH(OAc)3',
      reactants_1: [
        { smiles: 'O=C1CCCCC1', canonicalSmiles: 'O=C1CCCCC1' },
        { smiles: 'N', canonicalSmiles: 'N' },
      ],
    });
    state = store.getState();
    expect(state.manual_route_1?.reactionName).toBe('reductive amination');
    expect(leaves(store.currentRoute()!.root).map((n) => n.smiles)).toContain('O=C1CCCCC1');

    // ---------------------------------------------------------------- process 5
    const ketone = leaves(store.currentRoute()!.root).find((n) => n.smiles === 'O=C1CCCCC1')!;
    store.markProblematic(ketone.id, 'low_selectivity');
    store.setRankingWeight('fewest_changes', 0.8);
    await store.recommendRevisions();
    state = store.getState();
    expect(state.revisionError).toBeUndefined();
    expect(state.candidate_steps_1.length).toBeGreaterThan(0);
    expect(state.ranked_plans_1.length).toBeGreaterThan(0);
    expect(state.plan_scores_1).toHaveLength(state.candidate_plans_1.length);

    store.chooseRevision(state.ranked_plans_1[0].id);
    expect(store.getState().chosen_revision_1).toBeDefined();
    const stepsBefore = stepCount(store.currentRoute()!);
    await store.applyChosenRevision();
    state = store.getState();
    expect(stepCount(store.currentRoute()!)).toBeLessThan(stepsBefore);
    // The loop closed back onto route_2 and a round was recorded.
    expect(store.currentRoute()!.version).toBe('route_2');
    expect(state.revisionRounds).toHaveLength(1);
    expect(state.problematic_molecules_1).toHaveLength(0);

    // Every transformation of the design appears in the trace.
    const transforms = state.trace.map((t) => t.transform);
    for (const expected of [
      '[tool_1 match] -> [tool_2 extract] -> [tool_3 assign]',
      '[model generate]~',
      '[tool_3 select]',
      '[human decompose]',
      '[human select]',
      '[human specify]',
      '[tool_3 extract] -> [tool_3 compose] -> [tool_3 evaluate] -> [tool_3 rank]',
      '[human modify]',
    ]) {
      expect(transforms, `missing ${expected}`).toContain(expected);
    }
    const processesTouched = new Set(state.trace.map((t) => t.process));
    expect([...processesTouched].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('refuses the AI planner for a molecule allocated to the chemist', async () => {
    store.reset();
    await store.submitProduct('O=C1NCCCCCCCCCCCCCCNC(=O)c2ccccc21');
    const state = store.getState();
    expect(state.assessment?.ai_eligibility_1).toBe('too_complex');
    await store.generateAiRoutes(state.routeHistory[0].root.id);
    expect(store.getState().modelError).toMatch(/allocated this molecule to the chemist/);
    expect(store.getState().ai_routes_1).toHaveLength(0);
  });
});
