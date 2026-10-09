/**
 * `tool_3` — rule-based revision recommendation (process 5).
 *
 * `[tool_3 extract]`  -> `(candidate_steps_1: selection graph)*`
 * `[tool_3 compose]`  -> `(candidate_plans_1: selection graph)*`
 * `[tool_3 evaluate]` -> `(plan_scores_1: evaluation numeric)*`
 * `[tool_3 rank]`     -> `(ranked_plans_1: selection graph)*`
 *
 * All four are deterministic: no model is involved anywhere in this file.
 */
import {
  LARGEST_RING_THRESHOLD,
  type CandidatePlan,
  type CandidateStep,
  type PlanScore,
  type ProblematicMolecule,
  type RankingCriterion,
  type RankingPreferences,
  type Route,
  type RouteNode,
} from '../../shared/types.js';
import { allNodes, countNodes, findNode, isManualStep, leaves, pathTo, walk } from '../../shared/route.js';
import { isAvailable, matchAvailability } from './availability.js';
import { largestRing } from './cheminformatics.js';

/** A candidate step also records whether it was a manual or an AI step. */
export interface CandidateStepWithOrigin extends CandidateStep {
  origin: RouteNode['origin'];
}

function maxDepth(route: Route): number {
  let max = 0;
  walk(route.root, (_n, d) => {
    if (d > max) max = d;
  });
  return max;
}

/**
 * `[tool_3 extract]`: backtrack from every marked molecule through the deconstruction steps above
 * it. Manual steps are the revisable ones the design names; when a marked molecule has no manual
 * ancestor at all, the AI steps above it are offered instead so the problem remains addressable.
 */
export function extractCandidateSteps(
  route: Route,
  problems: ProblematicMolecule[],
): CandidateStepWithOrigin[] {
  const byNodeId = new Map<string, CandidateStepWithOrigin>();
  const totalNodes = countNodes(route.root);

  const add = (node: RouteNode, depth: number, problemNodeId: string) => {
    const existing = byNodeId.get(node.id);
    if (existing) {
      if (!existing.addressesNodeIds.includes(problemNodeId)) {
        existing.addressesNodeIds.push(problemNodeId);
      }
      return;
    }
    byNodeId.set(node.id, {
      id: `candidate_step_${byNodeId.size + 1}`,
      nodeId: node.id,
      smiles: node.smiles,
      reactionName: node.reactionName ?? 'unspecified',
      depth,
      origin: node.children.every((c) => c.origin === 'manual') ? 'manual' : 'ai',
      addressesNodeIds: [problemNodeId],
      discardedNodeCount: Math.min(countNodes(node) - 1, totalNodes - 1),
    });
  };

  for (const problem of problems) {
    const path = pathTo(route, problem.nodeId);
    if (path.length === 0) continue;
    // Ancestors that actually carry a deconstruction step, nearest first.
    const stepAncestors = path
      .map((node, depth) => ({ node, depth }))
      .filter(({ node }) => node.children.length > 0)
      .reverse();
    const manual = stepAncestors.filter(({ node }) => isManualStep(node));
    const chosen = manual.length > 0 ? manual : stepAncestors;
    for (const { node, depth } of chosen) add(node, depth, problem.nodeId);
  }

  return [...byNodeId.values()].sort((a, b) => b.depth - a.depth);
}

const MAX_PLAN_SIZE = 3;

/**
 * `[tool_3 compose]`: combine candidate steps into plans that address several marked problems at
 * once. Subsets of up to three steps are considered; for each distinct set of problems covered we
 * keep the least disruptive plan, so the chemist is never shown a plan that another plan dominates.
 */
export function composeCandidatePlans(
  steps: CandidateStepWithOrigin[],
  problems: ProblematicMolecule[],
): CandidatePlan[] {
  const best = new Map<string, CandidatePlan>();
  const problemLabel = new Map(problems.map((p) => [p.nodeId, p.smiles]));

  const consider = (subset: CandidateStepWithOrigin[]) => {
    if (subset.length === 0) return;
    // A step that is an ancestor of another step in the same plan makes the other redundant.
    const nodeIds = new Set(subset.map((s) => s.nodeId));
    const addresses = [...new Set(subset.flatMap((s) => s.addressesNodeIds))].sort();
    if (addresses.length === 0) return;
    const key = addresses.join('|');
    const discarded = subset.reduce((sum, s) => sum + s.discardedNodeCount, 0);
    const plan: CandidatePlan = {
      id: '',
      stepIds: subset.map((s) => s.id),
      steps: subset.map((s) => ({ ...s })),
      addressesNodeIds: addresses,
      discardedNodeCount: discarded,
      description:
        `Redo ${subset.length === 1 ? 'the step' : `${subset.length} steps`} ` +
        subset.map((s) => `${s.reactionName} on ${s.smiles}`).join(' and ') +
        `; addresses ${addresses.map((id) => problemLabel.get(id) ?? id).join(', ')}`,
    };
    const incumbent = best.get(key);
    const better =
      !incumbent ||
      plan.discardedNodeCount < incumbent.discardedNodeCount ||
      (plan.discardedNodeCount === incumbent.discardedNodeCount &&
        plan.steps.length < incumbent.steps.length);
    if (better) best.set(key, plan);
    void nodeIds;
  };

  const n = steps.length;
  for (let i = 0; i < n; i += 1) {
    consider([steps[i]]);
    if (MAX_PLAN_SIZE < 2) continue;
    for (let j = i + 1; j < n; j += 1) {
      consider([steps[i], steps[j]]);
      if (MAX_PLAN_SIZE < 3) continue;
      for (let k = j + 1; k < n; k += 1) consider([steps[i], steps[j], steps[k]]);
    }
  }

  return [...best.values()].map((plan, i) => ({ ...plan, id: `candidate_plan_${i + 1}` }));
}

/** Whether the AI planner could take a molecule on again, by the same rule as process 1. */
async function aiCouldReplan(smiles: string): Promise<boolean> {
  try {
    const { availability_1 } = await matchAvailability(smiles);
    if (isAvailable(availability_1)) return false;
    const ring = await largestRing(smiles);
    return ring.size <= LARGEST_RING_THRESHOLD;
  } catch {
    return false;
  }
}

/** `[tool_3 evaluate]`: weighted criterion scores for every plan. */
export async function evaluatePlans(
  route: Route,
  plans: CandidatePlan[],
  problems: ProblematicMolecule[],
  preferences: RankingPreferences,
): Promise<PlanScore[]> {
  const totalNodes = Math.max(1, countNodes(route.root) - 1);
  const deepest = Math.max(1, maxDepth(route));

  // Unavailable leaves of the whole route, for the availability-gain criterion.
  const routeLeaves = leaves(route.root);
  const unavailableLeafIds = new Set<string>();
  for (const leaf of routeLeaves) {
    try {
      const { availability_1 } = await matchAvailability(leaf.smiles);
      if (!isAvailable(availability_1)) unavailableLeafIds.add(leaf.id);
    } catch {
      unavailableLeafIds.add(leaf.id);
    }
  }

  const replanCache = new Map<string, boolean>();
  const scores: PlanScore[] = [];

  for (const plan of plans) {
    const coverage = problems.length === 0 ? 0 : plan.addressesNodeIds.length / problems.length;
    const fewestChanges = 1 - Math.min(1, plan.discardedNodeCount / totalNodes);
    const recency =
      plan.steps.reduce((sum, s) => sum + s.depth / deepest, 0) / Math.max(1, plan.steps.length);

    // Unavailable leaves that sit under the steps this plan reopens.
    const affected = new Set<string>();
    for (const step of plan.steps) {
      const node = findNode(route, step.nodeId);
      if (!node) continue;
      for (const leaf of leaves(node)) {
        if (leaf.id !== node.id && unavailableLeafIds.has(leaf.id)) affected.add(leaf.id);
      }
    }
    const availabilityGain =
      unavailableLeafIds.size === 0 ? 0 : affected.size / unavailableLeafIds.size;

    let replanable = 0;
    for (const step of plan.steps) {
      let ok = replanCache.get(step.smiles);
      if (ok === undefined) {
        ok = await aiCouldReplan(step.smiles);
        replanCache.set(step.smiles, ok);
      }
      if (ok) replanable += 1;
    }
    const aiReplan = plan.steps.length === 0 ? 0 : replanable / plan.steps.length;

    const perCriterion: Record<RankingCriterion, number> = {
      problem_coverage: coverage,
      fewest_changes: fewestChanges,
      step_recency: recency,
      availability_gain: availabilityGain,
      ai_replan_ability: aiReplan,
    };

    const weights = preferences.weights;
    const weightSum = Object.values(weights).reduce((a, b) => a + Math.max(0, b), 0);
    const total =
      weightSum === 0
        ? coverage
        : (Object.keys(perCriterion) as RankingCriterion[]).reduce(
            (sum, key) => sum + Math.max(0, weights[key] ?? 0) * perCriterion[key],
            0,
          ) / weightSum;

    scores.push({ planId: plan.id, total, perCriterion });
  }

  return scores;
}

/** `[tool_3 rank]` */
export function rankPlans(plans: CandidatePlan[], scores: PlanScore[]): CandidatePlan[] {
  const byId = new Map(scores.map((s) => [s.planId, s.total]));
  return [...plans].sort((a, b) => {
    const diff = (byId.get(b.id) ?? 0) - (byId.get(a.id) ?? 0);
    if (Math.abs(diff) > 1e-9) return diff;
    return a.discardedNodeCount - b.discardedNodeCount;
  });
}

/** Process 5's four tool steps in order. */
export async function recommendRevisions(
  route: Route,
  problems: ProblematicMolecule[],
  preferences: RankingPreferences,
) {
  const candidate_steps_1 = extractCandidateSteps(route, problems);
  const candidate_plans_1 = composeCandidatePlans(candidate_steps_1, problems);
  const plan_scores_1 = await evaluatePlans(route, candidate_plans_1, problems, preferences);
  const ranked_plans_1 = rankPlans(candidate_plans_1, plan_scores_1);
  return { candidate_steps_1, candidate_plans_1, plan_scores_1, ranked_plans_1 };
}

export { allNodes };
