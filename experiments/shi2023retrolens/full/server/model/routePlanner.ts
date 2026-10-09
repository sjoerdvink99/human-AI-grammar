/**
 * `model` — the AI-powered retrosynthetic route planning model (process 2).
 *
 * `[model generate]~` : `(route_1 + product_1 + ai_eligibility_1 + route_constraints_1)`
 *                    -> `(ai_routes_1: artifact graph)* + (route_confidences_1: evaluation numeric)*`
 *
 * The prompt is built only from the representations of the preceding state. Every predicted route
 * is validated here, where `ai_routes_1` is produced: SMILES must parse, the step graph must hang
 * together from the target molecule, and `route_constraints_1` is enforced rather than merely
 * requested. Routes that fail are dropped with a reason that the UI shows.
 */
import {
  type AiRoute,
  type AiRouteStep,
  type Assessment,
  type GenerateRoutesResult,
  type Route,
  type RouteConstraints,
} from '../../shared/types.js';
import { leaves, pathTo } from '../../shared/route.js';
import { isAvailable, matchAvailability } from '../tools/availability.js';
import { canonicalize } from '../tools/cheminformatics.js';
import { callModel, extractJson, ModelError } from '../provider.js';

const SYSTEM_PROMPT = `You are a retrosynthetic route planning model inside a chemistry workbench.
You propose one-step-at-a-time retrosynthetic deconstructions of a target molecule down to
commercially available building blocks, and you report a calibrated confidence for each route.
You reply with JSON only: no prose, no code fences, no explanation outside the JSON.`;

const OUTPUT_CONTRACT = `Reply with exactly this JSON shape:

{
  "routes": [
    {
      "confidence": 0.0,
      "rationale": "one sentence",
      "steps": [
        {
          "product": "SMILES of the molecule being deconstructed",
          "reaction_name": "named reaction or transformation class",
          "reactants": ["SMILES", "SMILES"],
          "conditions": "short reagent/condition note"
        }
      ]
    }
  ]
}

Rules for every route:
- The first step's "product" must be exactly the target molecule given above.
- Every later step's "product" must be a reactant introduced by an earlier step in the same route.
- "reactants" are precursors, written as valid SMILES with no reagent salts or solvents.
- Work retrosynthetically: reactants should be simpler and closer to catalog building blocks.
- "confidence" is a number between 0 and 1.`;

/** How a molecule in the current route reads in the prompt. */
function describeRouteContext(route: Route, targetNodeId: string): string {
  const path = pathTo(route, targetNodeId);
  if (path.length <= 1) {
    return 'The retrosynthetic tree so far contains only this target molecule.';
  }
  const lines = path.slice(0, -1).map((n, i) => {
    const next = path[i + 1];
    return `  ${i + 1}. ${n.smiles}  --[${n.reactionName ?? 'unspecified'}]-->  includes ${next.smiles}`;
  });
  const openLeaves = leaves(route.root)
    .filter((n) => n.id !== targetNodeId)
    .map((n) => n.smiles);
  return [
    'The retrosynthetic tree so far, from the overall target down to the molecule you must continue from:',
    ...lines,
    openLeaves.length
      ? `Other molecules still open elsewhere in the tree: ${openLeaves.join(', ')}`
      : 'No other molecules are open elsewhere in the tree.',
  ].join('\n');
}

function describeConstraints(c: RouteConstraints): string {
  const lines = [
    `- At most ${c.maxSteps} retrosynthetic steps per route.`,
    `- At most ${c.maxReactantsPerStep} reactants per step.`,
  ];
  if (c.requirePurchasableLeaves) {
    lines.push('- Every terminal reactant must be a common commercially available building block.');
  }
  if (c.avoidReactionClasses.length) {
    lines.push(`- Do not use these reaction classes: ${c.avoidReactionClasses.join(', ')}.`);
  }
  if (c.preferredReactionClasses.length) {
    lines.push(`- Prefer these reaction classes where chemically sensible: ${c.preferredReactionClasses.join(', ')}.`);
  }
  if (c.notes.trim()) lines.push(`- Additional requirement from the chemist: ${c.notes.trim()}`);
  return lines.join('\n');
}

export function buildPrompt(
  assessment: Assessment,
  route: Route,
  targetNodeId: string,
  constraints: RouteConstraints,
  routeCount: number,
): string {
  return [
    `Target molecule to deconstruct (product_1): ${assessment.product_1.smiles}`,
    `Canonical form: ${assessment.product_1.canonicalSmiles}`,
    `Availability of this molecule: ${assessment.availability_1}`,
    `Largest ring size: ${assessment.largest_ring_1.size} (${assessment.largest_ring_1.atomCount} heavy atoms)`,
    `Task allocation: ${assessment.ai_eligibility_1} — this molecule has been allocated to you.`,
    '',
    describeRouteContext(route, targetNodeId),
    '',
    'Constraints set by the chemist (route_constraints_1):',
    describeConstraints(constraints),
    '',
    `Propose ${routeCount} distinct alternative retrosynthetic routes for the target molecule.`,
    'Make them genuinely different in strategy, not variations of the same bond disconnection.',
    '',
    OUTPUT_CONTRACT,
  ].join('\n');
}

interface RawStep {
  product?: unknown;
  reaction_name?: unknown;
  reactants?: unknown;
  conditions?: unknown;
}

interface RawRoute {
  confidence?: unknown;
  rationale?: unknown;
  steps?: unknown;
}

function matchesClass(reactionName: string, cls: string): boolean {
  const name = reactionName.toLowerCase();
  const target = cls.toLowerCase();
  if (name.includes(target)) return true;
  const words = target.split(/[\s-]+/).filter((w) => w.length > 3);
  return words.length > 0 && words.every((w) => name.includes(w));
}

export class RouteRejected extends Error {}

/** Validate one predicted route against `route_constraints_1` and the chemistry we can check. */
async function validateRoute(
  raw: RawRoute,
  index: number,
  targetCanonical: string,
  constraints: RouteConstraints,
): Promise<AiRoute> {
  const rawSteps = Array.isArray(raw.steps) ? (raw.steps as RawStep[]) : [];
  if (rawSteps.length === 0) throw new RouteRejected('route had no steps');
  if (rawSteps.length > constraints.maxSteps) {
    throw new RouteRejected(
      `route had ${rawSteps.length} steps, over the limit of ${constraints.maxSteps}`,
    );
  }

  const steps: AiRouteStep[] = [];
  // Molecules that a step is allowed to deconstruct: the target, plus reactants seen so far.
  const openMolecules = new Set<string>([targetCanonical]);
  const consumed = new Set<string>();

  for (const rawStep of rawSteps) {
    if (typeof rawStep.product !== 'string' || typeof rawStep.reaction_name !== 'string') {
      throw new RouteRejected('a step was missing its product or reaction name');
    }
    const reactants = Array.isArray(rawStep.reactants) ? rawStep.reactants : [];
    if (reactants.length === 0) throw new RouteRejected('a step had no reactants');
    if (reactants.length > constraints.maxReactantsPerStep) {
      throw new RouteRejected(
        `a step had ${reactants.length} reactants, over the limit of ${constraints.maxReactantsPerStep}`,
      );
    }
    if (!reactants.every((r) => typeof r === 'string')) {
      throw new RouteRejected('a reactant was not a SMILES string');
    }

    for (const cls of constraints.avoidReactionClasses) {
      if (matchesClass(rawStep.reaction_name, cls)) {
        throw new RouteRejected(`used the avoided reaction class "${cls}"`);
      }
    }

    let canonicalProduct: string;
    try {
      canonicalProduct = await canonicalize(rawStep.product);
    } catch {
      throw new RouteRejected(`product "${rawStep.product}" is not a valid SMILES`);
    }
    const canonicalReactants: string[] = [];
    for (const r of reactants as string[]) {
      try {
        canonicalReactants.push(await canonicalize(r));
      } catch {
        throw new RouteRejected(`reactant "${r}" is not a valid SMILES`);
      }
    }

    if (!openMolecules.has(canonicalProduct)) {
      throw new RouteRejected(
        `step deconstructs "${rawStep.product}", which is neither the target nor a reactant of an earlier step`,
      );
    }
    if (canonicalReactants.includes(canonicalProduct)) {
      throw new RouteRejected('a step listed its own product as a reactant');
    }

    openMolecules.delete(canonicalProduct);
    consumed.add(canonicalProduct);
    for (const r of canonicalReactants) {
      if (!consumed.has(r)) openMolecules.add(r);
    }

    steps.push({
      product: rawStep.product,
      canonicalProduct,
      reactionName: rawStep.reaction_name,
      reactants: reactants as string[],
      canonicalReactants,
      conditions: typeof rawStep.conditions === 'string' ? rawStep.conditions : undefined,
    });
  }

  if (steps[0].canonicalProduct !== targetCanonical) {
    throw new RouteRejected('the first step does not deconstruct the target molecule');
  }

  // Leaves of the predicted route checked against tool_1.
  const leafSmiles: string[] = [];
  for (const step of steps) {
    step.canonicalReactants.forEach((canonical, i) => {
      if (!consumed.has(canonical)) leafSmiles.push(step.reactants[i]);
    });
  }
  const availableLeaves: string[] = [];
  const unavailableLeaves: string[] = [];
  for (const smiles of [...new Set(leafSmiles)]) {
    const { availability_1 } = await matchAvailability(smiles);
    (isAvailable(availability_1) ? availableLeaves : unavailableLeaves).push(smiles);
  }
  if (constraints.requirePurchasableLeaves && unavailableLeaves.length > 0) {
    throw new RouteRejected(
      `leaves not in the purchasable catalog: ${unavailableLeaves.join(', ')}`,
    );
  }

  const confidenceRaw = typeof raw.confidence === 'number' ? raw.confidence : 0.5;
  const confidence = Math.min(1, Math.max(0, confidenceRaw));

  return {
    id: `ai_route_${index + 1}`,
    steps,
    confidence,
    rationale: typeof raw.rationale === 'string' ? raw.rationale : '',
    availableLeaves,
    unavailableLeaves,
  };
}

/** `[model generate]~` with validation of its output. */
export async function generateAiRoutes(args: {
  assessment: Assessment;
  route: Route;
  targetNodeId: string;
  constraints: RouteConstraints;
  routeCount?: number;
}): Promise<GenerateRoutesResult> {
  const { assessment, route, targetNodeId, constraints } = args;
  if (assessment.ai_eligibility_1 !== 'eligible') {
    throw new ModelError(
      `molecule is not allocated to the AI planner (ai_eligibility_1 = ${assessment.ai_eligibility_1})`,
    );
  }
  const routeCount = args.routeCount ?? 4;
  const prompt = buildPrompt(assessment, route, targetNodeId, constraints, routeCount);
  const response = await callModel({ system: SYSTEM_PROMPT, prompt });

  const parsed = extractJson(response.text) as { routes?: unknown };
  const rawRoutes = Array.isArray(parsed?.routes)
    ? (parsed.routes as RawRoute[])
    : Array.isArray(parsed)
      ? (parsed as RawRoute[])
      : [];
  if (rawRoutes.length === 0) throw new ModelError('model returned no routes');

  const ai_routes_1: AiRoute[] = [];
  const rejected: { reason: string; raw: unknown }[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rawRoutes.length; i += 1) {
    try {
      const validated = await validateRoute(
        rawRoutes[i],
        ai_routes_1.length,
        assessment.product_1.canonicalSmiles,
        constraints,
      );
      const signature = validated.steps
        .map((s) => `${s.canonicalProduct}>${s.canonicalReactants.join('.')}`)
        .join('|');
      if (seen.has(signature)) {
        rejected.push({ reason: 'duplicate of another predicted route', raw: rawRoutes[i] });
        continue;
      }
      seen.add(signature);
      ai_routes_1.push(validated);
    } catch (err) {
      rejected.push({ reason: (err as Error).message, raw: rawRoutes[i] });
    }
  }

  return {
    ai_routes_1,
    route_confidences_1: ai_routes_1.map((r) => r.confidence),
    rejected,
    rawResponse: response.text,
  };
}
