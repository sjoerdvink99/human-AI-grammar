import { describe, expect, it } from 'vitest';
import { canonicalize, largestRing, ringSizes, molGraph } from '../server/tools/cheminformatics';
import { matchAvailability } from '../server/tools/availability';
import { assessMolecule, assignDeconstruction, selectHighestConfidence } from '../server/tools/allocation';
import {
  composeCandidatePlans,
  evaluatePlans,
  extractCandidateSteps,
  rankPlans,
} from '../server/tools/revision';
import { applyManualRoute, applyRevision, graftAiRoute, initialRoute, leaves, stepCount } from '../shared/route';
import { DEFAULT_RANKING_PREFERENCES, type AiRoute, type ProblematicMolecule } from '../shared/types';

describe('tool_2 — cheminformatics', () => {
  it('canonicalises equivalent SMILES to the same string', async () => {
    expect(await canonicalize('C1=CC=CC=C1')).toBe(await canonicalize('c1ccccc1'));
  });

  it('reports no ring for an acyclic molecule', async () => {
    const result = await largestRing('CCCCO');
    expect(result.size).toBe(0);
    expect(result.atomCount).toBe(5);
  });

  it('finds the largest ring in a fused bicyclic', async () => {
    const result = await largestRing('c1ccc2c(c1)cccc2CC(=O)NC3CCCCC3');
    expect(result.ringSizes.sort((a, b) => a - b)).toEqual([6, 6, 6]);
    expect(result.size).toBe(6);
  });

  it('finds a macrocyclic ring', async () => {
    const result = await largestRing('C1CCCCCCCCCCCCC1');
    expect(result.size).toBe(14);
  });

  it('counts both rings of a spiro system', async () => {
    const result = await largestRing('C1CCC2(CC1)CCCCC2');
    expect(result.ringSizes).toEqual([6, 6]);
  });

  it('perceives rings over a hand-built graph', async () => {
    const graph = await molGraph('C1CCC1CC2CCCCC2');
    expect(ringSizes(graph).sort((a, b) => a - b)).toEqual([4, 6]);
  });

  it('rejects an invalid SMILES', async () => {
    await expect(canonicalize('not-a-molecule')).rejects.toThrow();
  });
});

describe('tool_1 — purchasable catalog', () => {
  it('matches a catalog entry written non-canonically', async () => {
    const { availability_1, entry } = await matchAvailability('C(c1ccccc1)N');
    expect(availability_1).toBe('purchasable');
    expect(entry?.name).toBe('benzylamine');
  });

  it('reports an unlisted molecule as unavailable', async () => {
    const { availability_1 } = await matchAvailability('O=C(Cc1ccccc1)NC1CCCCC1');
    expect(availability_1).toBe('unavailable');
  });
});

describe('tool_3 — assign', () => {
  it('needs no deconstruction when the molecule is available', () => {
    expect(assignDeconstruction('purchasable', { size: 18, ringSizes: [18], atomCount: 20 })).toBe(
      'no_deconstruction_needed',
    );
  });

  it('allocates to the AI planner at the 12-atom threshold', () => {
    expect(assignDeconstruction('unavailable', { size: 12, ringSizes: [12], atomCount: 14 })).toBe('eligible');
  });

  it('allocates to the chemist above the threshold', () => {
    expect(assignDeconstruction('unavailable', { size: 13, ringSizes: [13], atomCount: 15 })).toBe('too_complex');
  });

  it('runs the whole of process 1 for a macrocycle', async () => {
    const assessment = await assessMolecule('O=C1NCCCCCCCCCCCCCCNC(=O)c2ccccc21');
    expect(assessment.availability_1).toBe('unavailable');
    expect(assessment.largest_ring_1.size).toBeGreaterThan(12);
    expect(assessment.ai_eligibility_1).toBe('too_complex');
  });
});

const aiRoute = (id: string, confidence: number, available: string[] = []): AiRoute => ({
  id,
  confidence,
  rationale: '',
  availableLeaves: available,
  unavailableLeaves: [],
  steps: [
    {
      product: 'O=C(Cc1ccccc1)NC1CCCCC1',
      canonicalProduct: 'O=C(Cc1ccccc1)NC1CCCCC1',
      reactionName: 'amide coupling',
      reactants: ['OC(=O)Cc1ccccc1', 'NC1CCCCC1'],
      canonicalReactants: ['O=C(O)Cc1ccccc1', 'NC1CCCCC1'],
    },
  ],
});

describe('tool_3 — select', () => {
  it('picks the highest confidence route', () => {
    const picked = selectHighestConfidence([aiRoute('a', 0.4), aiRoute('b', 0.8), aiRoute('c', 0.6)]);
    expect(picked?.id).toBe('b');
  });

  it('breaks ties on available leaves', () => {
    const picked = selectHighestConfidence([
      aiRoute('a', 0.7, ['x']),
      aiRoute('b', 0.7, ['x', 'y']),
    ]);
    expect(picked?.id).toBe('b');
  });

  it('returns nothing for an empty collection', () => {
    expect(selectHighestConfidence([])).toBeUndefined();
  });
});

describe('route graph operations', () => {
  it('grafts an AI route under the target, keeping the earlier version intact', async () => {
    const assessment = await assessMolecule('O=C(Cc1ccccc1)NC1CCCCC1');
    const route_1 = initialRoute(assessment);
    const route_2 = graftAiRoute(route_1, route_1.root.id, aiRoute('ai_route_1', 0.9), 'route_2');
    expect(route_1.root.children).toHaveLength(0);
    expect(route_2.root.children).toHaveLength(2);
    expect(route_2.version).toBe('route_2');
    expect(stepCount(route_2)).toBe(1);
  });

  it('replaces downstream steps when a manual deconstruction is applied', async () => {
    const assessment = await assessMolecule('O=C(Cc1ccccc1)NC1CCCCC1');
    const route_1 = initialRoute(assessment);
    const withAi = graftAiRoute(route_1, route_1.root.id, aiRoute('ai_route_1', 0.9), 'route_2');
    const manual = applyManualRoute(withAi, {
      targetNodeId: withAi.root.id,
      productSmiles: withAi.root.smiles,
      reactionName: 'reductive amination',
      reactants_1: [{ smiles: 'O=Cc1ccccc1', canonicalSmiles: 'O=Cc1ccccc1' }],
    });
    expect(manual.root.children).toHaveLength(1);
    expect(manual.root.reactionName).toBe('reductive amination');
    expect(leaves(manual.root).map((n) => n.smiles)).toEqual(['O=Cc1ccccc1']);
  });
});

describe('tool_3 — revision recommendation (process 5)', () => {
  /** A two-step manual route: target -> acid + amine, then acid -> aryl halide + reagent. */
  async function buildRoute() {
    const assessment = await assessMolecule('O=C(Cc1ccccc1)NC1CCCCC1');
    let route = initialRoute(assessment);
    route = applyManualRoute(route, {
      targetNodeId: route.root.id,
      productSmiles: route.root.smiles,
      reactionName: 'amide coupling',
      reactants_1: [
        { smiles: 'OC(=O)Cc1ccccc1', canonicalSmiles: 'O=C(O)Cc1ccccc1' },
        { smiles: 'NC1CCCCC1', canonicalSmiles: 'NC1CCCCC1' },
      ],
    });
    const acid = route.root.children[0];
    route = applyManualRoute(route, {
      targetNodeId: acid.id,
      productSmiles: acid.smiles,
      reactionName: 'SN2 alkylation',
      reactants_1: [
        { smiles: 'BrCc1ccccc1', canonicalSmiles: 'BrCc1ccccc1' },
        { smiles: 'N#CC', canonicalSmiles: 'CC#N' },
      ],
    });
    return route;
  }

  it('extracts the manual steps above a marked molecule, deepest first', async () => {
    const route = await buildRoute();
    const alkylLeaf = route.root.children[0].children[0];
    const problems: ProblematicMolecule[] = [
      { nodeId: alkylLeaf.id, smiles: alkylLeaf.smiles, problem: 'hazardous' },
    ];
    const steps = extractCandidateSteps(route, problems);
    expect(steps).toHaveLength(2);
    expect(steps[0].depth).toBeGreaterThan(steps[1].depth);
    expect(steps[0].reactionName).toBe('SN2 alkylation');
    expect(steps.every((s) => s.origin === 'manual')).toBe(true);
  });

  it('composes plans that cover several problems at once', async () => {
    const route = await buildRoute();
    const amine = route.root.children[1];
    const alkylLeaf = route.root.children[0].children[0];
    const problems: ProblematicMolecule[] = [
      { nodeId: amine.id, smiles: amine.smiles, problem: 'expensive' },
      { nodeId: alkylLeaf.id, smiles: alkylLeaf.smiles, problem: 'hazardous' },
    ];
    const steps = extractCandidateSteps(route, problems);
    const plans = composeCandidatePlans(steps, problems);
    expect(plans.length).toBeGreaterThan(1);
    expect(plans.some((p) => p.addressesNodeIds.length === 2)).toBe(true);
    // No two plans cover exactly the same problems.
    const keys = plans.map((p) => p.addressesNodeIds.join('|'));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('ranks by the chemist-weighted score and applies the chosen plan', async () => {
    const route = await buildRoute();
    const alkylLeaf = route.root.children[0].children[0];
    const problems: ProblematicMolecule[] = [
      { nodeId: alkylLeaf.id, smiles: alkylLeaf.smiles, problem: 'hazardous' },
    ];
    const steps = extractCandidateSteps(route, problems);
    const plans = composeCandidatePlans(steps, problems);
    const scores = await evaluatePlans(route, plans, problems, DEFAULT_RANKING_PREFERENCES);
    expect(scores).toHaveLength(plans.length);
    expect(scores.every((s) => s.total >= 0 && s.total <= 1)).toBe(true);

    const ranked = rankPlans(plans, scores);
    const byId = new Map(scores.map((s) => [s.planId, s.total]));
    for (let i = 1; i < ranked.length; i += 1) {
      expect(byId.get(ranked[i - 1].id)!).toBeGreaterThanOrEqual(byId.get(ranked[i].id)!);
    }

    const before = stepCount(route);
    const revised = applyRevision(route, ranked[0]);
    expect(revised.version).toBe('route_2');
    expect(stepCount(revised)).toBeLessThan(before);
    expect(stepCount(route)).toBe(before);
  });

  it('weights change the ranking', async () => {
    const route = await buildRoute();
    const amine = route.root.children[1];
    const alkylLeaf = route.root.children[0].children[0];
    const problems: ProblematicMolecule[] = [
      { nodeId: amine.id, smiles: amine.smiles, problem: 'expensive' },
      { nodeId: alkylLeaf.id, smiles: alkylLeaf.smiles, problem: 'hazardous' },
    ];
    const steps = extractCandidateSteps(route, problems);
    const plans = composeCandidatePlans(steps, problems);

    const coverageFirst = rankPlans(
      plans,
      await evaluatePlans(route, plans, problems, {
        weights: {
          problem_coverage: 1,
          fewest_changes: 0,
          step_recency: 0,
          availability_gain: 0,
          ai_replan_ability: 0,
        },
      }),
    );
    const minimalFirst = rankPlans(
      plans,
      await evaluatePlans(route, plans, problems, {
        weights: {
          problem_coverage: 0,
          fewest_changes: 1,
          step_recency: 0,
          availability_gain: 0,
          ai_replan_ability: 0,
        },
      }),
    );
    expect(coverageFirst[0].addressesNodeIds).toHaveLength(2);
    expect(minimalFirst[0].discardedNodeCount).toBeLessThanOrEqual(coverageFirst[0].discardedNodeCount);
  });
});
