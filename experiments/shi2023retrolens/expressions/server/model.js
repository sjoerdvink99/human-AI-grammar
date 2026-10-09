/**
 * The one generative transformation in design.json:
 *   process 2: (route_1 + product_1 + ai_eligibility_1 + route_constraints_1)
 *              -> [model generate]~ -> (ai_routes_1)* + (route_confidences_1)*
 *
 * The prompt is built *only* from the representations in the preceding state.
 * Output is validated in code: malformed candidates are dropped and every
 * constraint in route_constraints_1 is re-checked here, not merely stated in
 * the prompt.
 */
import { callModel, extractJson } from './provider.js';
import { isAvailable } from './tools.js';

const SYSTEM = `You are a planning component inside a route-planning workbench.
You work on abstract directed graphs of structure strings. A route is a tree whose
root is the target node; each step names one product node and one or more reactant
nodes that are consumed to make it. Reactant nodes that no step produces are leaves.
You output JSON only, with no prose and no code fences. You never comment on how any
transformation would be carried out in practice; you only propose graph structure and
short structural labels.`;

export const DEFAULT_CONSTRAINTS = {
  maxSteps: 3,
  maxBranching: 2,
  requireAvailableLeaves: false,
  avoidMotifs: [],
  notes: '',
  candidateCount: 3,
};

export function buildPrompt({ route, product, eligibility, constraints }) {
  const c = { ...DEFAULT_CONSTRAINTS, ...constraints };
  return [
    'Propose candidate route graphs for the target below.',
    '',
    '## product_1 (target, formal)',
    JSON.stringify({ id: route.nodes[0]?.id ?? 'n0', structure: product }),
    '',
    '## ai_eligibility_1 (label)',
    JSON.stringify(eligibility),
    '',
    '## route_1 (current route graph)',
    JSON.stringify({ nodes: route.nodes, steps: route.steps }),
    '',
    '## route_constraints_1 (instruction record)',
    JSON.stringify(c),
    '',
    '## Requirements',
    `- Return exactly ${c.candidateCount} candidates.`,
    `- Each candidate has at most ${c.maxSteps} steps.`,
    `- No step may have more than ${c.maxBranching} reactants.`,
    c.requireAvailableLeaves
      ? '- Every leaf must be a short, commonly stocked building-block string.'
      : '- Leaves may be any structure string.',
    c.avoidMotifs.length
      ? `- No node structure may contain any of these substrings: ${c.avoidMotifs.join(', ')}.`
      : '- No motif restrictions.',
    c.notes ? `- Additional note from the user: ${c.notes}` : '',
    '- The first node of every candidate must be the target, with role "target".',
    '- confidence is a number between 0 and 1.',
    '',
    '## Output schema',
    JSON.stringify(
      {
        candidates: [
          {
            confidence: 0.0,
            rationale: 'one short sentence about the graph shape',
            nodes: [{ id: 'n0', structure: '<string>', role: 'target|precursor' }],
            steps: [{ id: 's1', productId: 'n0', reactantIds: ['n1'], label: 'short label' }],
          },
        ],
      },
      null,
      2,
    ),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * @returns {Promise<{ aiRoutes: any[], routeConfidences: number[], rejected: any[], promptChars: number }>}
 */
export async function generateAiRoutes({ route, product, eligibility, constraints }) {
  if (eligibility !== 'eligible') {
    const err = new Error(
      `ai_eligibility_1 is "${eligibility}"; the generate step only runs when it is "eligible"`,
    );
    err.status = 409;
    throw err;
  }
  const prompt = buildPrompt({ route, product, eligibility, constraints });
  const { text } = await callModel({ system: SYSTEM, prompt });

  let parsed;
  try {
    parsed = extractJson(text);
  } catch (e) {
    const err = new Error(`could not parse model output: ${e.message}`);
    err.status = 502;
    err.detail = text.slice(0, 2000);
    throw err;
  }

  const raw = Array.isArray(parsed) ? parsed : (parsed.candidates ?? []);
  const aiRoutes = [];
  const routeConfidences = [];
  const rejected = [];

  raw.forEach((cand, i) => {
    const result = validateCandidate(cand, { product, constraints, index: i });
    if (result.ok) {
      aiRoutes.push(result.route);
      routeConfidences.push(result.confidence);
    } else {
      rejected.push({ index: i, reasons: result.reasons, confidence: cand?.confidence ?? null });
    }
  });

  return { aiRoutes, routeConfidences, rejected, promptChars: prompt.length };
}

export function validateCandidate(cand, { product, constraints, index = 0 }) {
  const c = { ...DEFAULT_CONSTRAINTS, ...constraints };
  const reasons = [];
  if (!cand || typeof cand !== 'object') return { ok: false, reasons: ['not an object'] };

  const nodes = Array.isArray(cand.nodes) ? cand.nodes : [];
  const steps = Array.isArray(cand.steps) ? cand.steps : [];
  if (!nodes.length) reasons.push('no nodes');
  if (!steps.length) reasons.push('no steps');

  const ids = new Set();
  for (const n of nodes) {
    if (!n || typeof n.id !== 'string' || typeof n.structure !== 'string' || !n.structure.trim()) {
      reasons.push('node missing id or structure');
      continue;
    }
    if (ids.has(n.id)) reasons.push(`duplicate node id ${n.id}`);
    ids.add(n.id);
  }
  for (const s of steps) {
    if (!s || typeof s.productId !== 'string' || !Array.isArray(s.reactantIds)) {
      reasons.push('step missing productId or reactantIds');
      continue;
    }
    if (!ids.has(s.productId)) reasons.push(`step product ${s.productId} is not a node`);
    for (const r of s.reactantIds) if (!ids.has(r)) reasons.push(`step reactant ${r} is not a node`);
    if (s.reactantIds.length > c.maxBranching)
      reasons.push(`step ${s.id ?? '?'} has ${s.reactantIds.length} reactants > maxBranching ${c.maxBranching}`);
    if (s.reactantIds.includes(s.productId)) reasons.push('step consumes its own product');
  }
  if (steps.length > c.maxSteps) reasons.push(`${steps.length} steps > maxSteps ${c.maxSteps}`);

  // the target must be present
  const root = nodes[0];
  if (!root || root.structure.trim() !== String(product).trim())
    reasons.push('first node is not the target structure');

  // acyclicity: every node reachable from the root, no cycles
  if (!reasons.length) {
    const producedBy = new Map(steps.map((s) => [s.productId, s]));
    const seen = new Set();
    const walk = (id, stack) => {
      if (stack.has(id)) {
        reasons.push('route graph contains a cycle');
        return;
      }
      seen.add(id);
      const step = producedBy.get(id);
      if (!step) return;
      for (const r of step.reactantIds) walk(r, new Set([...stack, id]));
    };
    walk(root.id, new Set());
    const unreachable = [...ids].filter((id) => !seen.has(id));
    if (unreachable.length) reasons.push(`unreachable nodes: ${unreachable.join(', ')}`);
  }

  // constraints re-checked in code
  for (const motif of c.avoidMotifs) {
    const m = String(motif).trim();
    if (!m) continue;
    const hit = nodes.find((n) => typeof n.structure === 'string' && n.structure.includes(m));
    if (hit) reasons.push(`node ${hit.id} contains avoided motif "${m}"`);
  }

  const leafIds = [...ids].filter((id) => !steps.some((s) => s.productId === id));
  const leaves = nodes.filter((n) => leafIds.includes(n.id));
  if (c.requireAvailableLeaves) {
    const missing = leaves.filter((n) => !isAvailable(n.structure));
    if (missing.length)
      reasons.push(`leaves not in catalog: ${missing.map((n) => n.structure).join(', ')}`);
  }

  const confidence = clamp01(Number(cand.confidence));
  if (reasons.length) return { ok: false, reasons };

  return {
    ok: true,
    confidence,
    route: {
      id: `ai_route_${index + 1}`,
      source: 'model',
      rationale: typeof cand.rationale === 'string' ? cand.rationale : '',
      nodes: nodes.map((n, i) => ({
        id: n.id,
        structure: n.structure.trim(),
        role: i === 0 ? 'target' : 'precursor',
        availability: isAvailable(n.structure) ? 'in_stock' : 'not_in_stock',
      })),
      steps: steps.map((s, i) => ({
        id: s.id ?? `s${i + 1}`,
        productId: s.productId,
        reactantIds: s.reactantIds,
        label: typeof s.label === 'string' ? s.label : 'step',
        source: 'model',
      })),
    },
  };
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0.5;
  return Math.min(1, Math.max(0, x));
}
