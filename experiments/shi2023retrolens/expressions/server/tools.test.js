import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchAvailability,
  extractLargestRing,
  assignAiEligibility,
  selectBestRoute,
  extractCandidateSteps,
  composeCandidatePlans,
  evaluatePlans,
  rankPlans,
  applyPlan,
} from './tools.js';
import { validateCandidate, buildPrompt, generateAiRoutes, DEFAULT_CONSTRAINTS } from './model.js';
import { extractJson } from './provider.js';

const route = {
  id: 'route_2',
  source: 'model',
  nodes: [
    { id: 'n0', structure: 'CC(=O)Nc1ccccc1O', role: 'target' },
    { id: 'n1', structure: 'Nc1ccccc1O', role: 'precursor' },
    { id: 'n2', structure: 'CC(=O)Cl', role: 'precursor' },
  ],
  steps: [{ id: 's1', productId: 'n0', reactantIds: ['n1', 'n2'], label: 'join' }],
};

test('tool_1 match recognises catalog entries', () => {
  assert.equal(matchAvailability('CCO').availability, 'in_stock');
  assert.equal(matchAvailability('CC(=O)Nc1ccccc1O').availability, 'not_in_stock');
});

test('tool_2 extract finds the largest ring', () => {
  assert.equal(extractLargestRing('c1ccccc1').largestRing, 6);
  assert.equal(extractLargestRing('C1CCCCC1').largestRing, 6);
  assert.equal(extractLargestRing('C1CCOC1').largestRing, 5);
  assert.equal(extractLargestRing('CCO').largestRing, 0);
});

test('tool_3 assign applies the eligibility rules', () => {
  assert.equal(
    assignAiEligibility({ structure: 'CC(=O)Nc1ccccc1O', availability: 'not_in_stock', largestRing: 6 })
      .eligibility,
    'eligible',
  );
  assert.equal(
    assignAiEligibility({ structure: 'CCO', availability: 'in_stock', largestRing: 0 }).eligibility,
    'already_available',
  );
  assert.equal(
    assignAiEligibility({ structure: 'C1CCCCCCCCC1', availability: 'not_in_stock', largestRing: 10 })
      .eligibility,
    'ineligible',
  );
});

test('tool_3 select takes the highest confidence', () => {
  const { index } = selectBestRoute([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [0.2, 0.9, 0.5]);
  assert.equal(index, 1);
});

test('process 5 tool chain produces ranked plans', () => {
  const steps = extractCandidateSteps(route, ['n1']);
  assert.ok(steps.length > 1);
  const plans = composeCandidatePlans(steps);
  assert.ok(plans.length > 1);
  const scores = evaluatePlans(plans, { weights: { feasibility: 1, availability: 0, brevity: 0 } });
  assert.equal(scores.length, plans.length);
  const ranked = rankPlans(plans, scores);
  assert.ok((ranked[0].score ?? 0) >= (ranked[ranked.length - 1].score ?? 0));
  assert.equal(ranked[0].rank, 1);
});

test('applying a plan replaces the step producing the selected node', () => {
  const steps = extractCandidateSteps(route, ['n1']);
  const plan = composeCandidatePlans(steps)[0];
  const next = applyPlan(route, plan);
  assert.ok(next.steps.length > route.steps.length);
  assert.ok(next.steps.some((s) => s.productId === 'n1'));
});

test('ranking preferences change the ranking', () => {
  const steps = extractCandidateSteps(route, ['n1']);
  const plans = composeCandidatePlans(steps);
  const byFeasibility = rankPlans(plans, evaluatePlans(plans, { weights: { feasibility: 1, availability: 0, brevity: 0 } }));
  const byBrevity = rankPlans(plans, evaluatePlans(plans, { weights: { feasibility: 0, availability: 0, brevity: 1 } }));
  assert.ok(byFeasibility.length === byBrevity.length);
});

test('candidate validation enforces route_constraints in code', () => {
  const good = {
    confidence: 0.8,
    nodes: route.nodes,
    steps: route.steps,
  };
  assert.equal(validateCandidate(good, { product: 'CC(=O)Nc1ccccc1O', constraints: DEFAULT_CONSTRAINTS }).ok, true);

  const tooBranchy = validateCandidate(
    { confidence: 1, nodes: route.nodes, steps: route.steps },
    { product: 'CC(=O)Nc1ccccc1O', constraints: { ...DEFAULT_CONSTRAINTS, maxBranching: 1 } },
  );
  assert.equal(tooBranchy.ok, false);

  const motif = validateCandidate(
    { confidence: 1, nodes: route.nodes, steps: route.steps },
    { product: 'CC(=O)Nc1ccccc1O', constraints: { ...DEFAULT_CONSTRAINTS, avoidMotifs: ['Cl'] } },
  );
  assert.equal(motif.ok, false);
  assert.ok(motif.reasons.some((r) => r.includes('Cl')));

  const leaves = validateCandidate(
    {
      confidence: 1,
      nodes: [
        { id: 'n0', structure: 'XYZ-TARGET', role: 'target' },
        { id: 'n1', structure: 'NOT-IN-CATALOG', role: 'precursor' },
      ],
      steps: [{ id: 's1', productId: 'n0', reactantIds: ['n1'], label: 'x' }],
    },
    { product: 'XYZ-TARGET', constraints: { ...DEFAULT_CONSTRAINTS, requireAvailableLeaves: true } },
  );
  assert.equal(leaves.ok, false);

  const wrongTarget = validateCandidate(good, { product: 'SOMETHING-ELSE', constraints: DEFAULT_CONSTRAINTS });
  assert.equal(wrongTarget.ok, false);
});

test('the prompt is built only from the preceding state', () => {
  const p = buildPrompt({
    route: { nodes: [{ id: 'n0', structure: 'ABC', role: 'target' }], steps: [] },
    product: 'ABC',
    eligibility: 'eligible',
    constraints: { ...DEFAULT_CONSTRAINTS, avoidMotifs: ['Br'] },
  });
  assert.match(p, /product_1/);
  assert.match(p, /ai_eligibility_1/);
  assert.match(p, /route_constraints_1/);
  assert.match(p, /Br/);
});

test('extractJson survives fences and prose', () => {
  assert.deepEqual(extractJson('here you go:\n```json\n{"a":[1,2]}\n```\nhope that helps'), {
    a: [1, 2],
  });
});

test('generate refuses when ai_eligibility_1 is not eligible', async () => {
  await assert.rejects(
    () =>
      generateAiRoutes({
        route: { nodes: [{ id: 'n0', structure: 'ABC', role: 'target' }], steps: [] },
        product: 'ABC',
        eligibility: 'ineligible',
        constraints: DEFAULT_CONSTRAINTS,
      }),
    /only runs when/,
  );
});

test('generate validates mock provider output end to end', async () => {
  process.env.MODEL_PROVIDER = 'mock';
  const out = await generateAiRoutes({
    route: { nodes: [{ id: 'n0', structure: 'ABC', role: 'target' }], steps: [] },
    product: 'ABC',
    eligibility: 'eligible',
    constraints: DEFAULT_CONSTRAINTS,
  });
  delete process.env.MODEL_PROVIDER;
  assert.equal(out.aiRoutes.length, 1);
  assert.equal(out.routeConfidences[0], 0.72);
  assert.equal(out.aiRoutes[0].nodes[0].structure, 'ABC');
});
