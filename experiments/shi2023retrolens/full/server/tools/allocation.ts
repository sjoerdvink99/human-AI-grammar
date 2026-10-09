/**
 * `tool_3` — rule-based task allocation.
 *
 * `[tool_3 assign]`  -> `(ai_eligibility_1: label categorical)`   (process 1)
 * `[tool_3 select]`  -> `(route_2: artifact graph)`               (process 2)
 */
import {
  LARGEST_RING_THRESHOLD,
  type AiEligibility,
  type AiRoute,
  type Assessment,
  type Availability,
  type LargestRing,
  type Product,
} from '../../shared/types.js';
import { isAvailable, matchAvailability } from './availability.js';
import { canonicalize, largestRing } from './cheminformatics.js';

/**
 * `[tool_3 assign]`: an available molecule needs no further deconstruction; otherwise the AI
 * planner takes it when its largest ring is at or below the design's 12-atom threshold, and the
 * chemist takes it when it is larger.
 */
export function assignDeconstruction(
  availability: Availability,
  largest: LargestRing,
): AiEligibility {
  if (isAvailable(availability)) return 'no_deconstruction_needed';
  return largest.size <= LARGEST_RING_THRESHOLD ? 'eligible' : 'too_complex';
}

/** The whole of process 1 for one molecule. */
export async function assessMolecule(smiles: string, name?: string): Promise<Assessment> {
  const canonical = await canonicalize(smiles);
  const product_1: Product = { smiles: smiles.trim(), canonicalSmiles: canonical, name };

  // [tool_1 match]
  const { availability_1, entry } = await matchAvailability(smiles);
  // [tool_2 extract]
  const largest_ring_1 = await largestRing(smiles);
  // [tool_3 assign]
  const ai_eligibility_1 = assignDeconstruction(availability_1, largest_ring_1);

  return {
    product_1,
    availability_1,
    largest_ring_1,
    ai_eligibility_1,
    catalogMatch: entry ? { name: entry.name, supplier: entry.supplier } : undefined,
  };
}

/**
 * `[tool_3 select]`: the system displays the highest-confidence route. Ties are broken by the
 * route with more available leaves, then by the shorter route.
 */
export function selectHighestConfidence(routes: AiRoute[]): AiRoute | undefined {
  if (routes.length === 0) return undefined;
  return [...routes].sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    if (b.availableLeaves.length !== a.availableLeaves.length) {
      return b.availableLeaves.length - a.availableLeaves.length;
    }
    return a.steps.length - b.steps.length;
  })[0];
}
