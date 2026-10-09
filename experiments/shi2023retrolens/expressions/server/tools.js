/**
 * Deterministic `[tool …]` transformations from design.json.
 *
 * tool_1 — catalog match          (process 1, step 1)
 * tool_2 — ring extraction        (process 1, step 2)
 * tool_3 — everything else: assign / select / extract / compose / evaluate / rank
 *
 * Structure strings are handled as opaque SMILES-like *strings*: this module does
 * graph/string bookkeeping only. It makes no chemical claims — the "templates"
 * below are abstract string disconnections used to populate the UI.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(join(here, 'catalog.json'), 'utf8'));
const AVAILABLE = new Set(catalog.available.map(normalize));

export function normalize(s) {
  return String(s ?? '').trim();
}

/* ------------------------------------------------------------------ tool_1 */
/** [tool_1 match] → (availability_1: label categorical) */
export function matchAvailability(structure) {
  const key = normalize(structure);
  const hit = AVAILABLE.has(key);
  return {
    availability: hit ? 'in_stock' : 'not_in_stock',
    catalogSize: AVAILABLE.size,
    matched: hit ? key : null,
  };
}

export function isAvailable(structure) {
  return AVAILABLE.has(normalize(structure));
}

/* ------------------------------------------------------------------ tool_2 */
/**
 * [tool_2 extract] → (largest_ring_1: artifact numeric)
 *
 * Counts atom tokens between matching ring-closure digits in the string.
 * Branch-aware only to the extent that atoms inside branches between the two
 * closure points are counted; this is an approximation, not a ring perception
 * algorithm, and is documented as such in NOTES.md.
 */
export function extractLargestRing(structure) {
  const s = normalize(structure);
  const atomIndexAt = [];
  let atoms = 0;
  const tokens = [];
  for (let i = 0; i < s.length; ) {
    if (s[i] === '[') {
      const end = s.indexOf(']', i);
      const stop = end === -1 ? s.length : end + 1;
      tokens.push({ kind: 'atom', at: atoms++ });
      i = stop;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (/^(Cl|Br)$/.test(two)) {
      tokens.push({ kind: 'atom', at: atoms++ });
      i += 2;
      continue;
    }
    const ch = s[i];
    if (/[A-Za-z]/.test(ch)) {
      if (/[BCNOPSFIbcnops]/.test(ch)) tokens.push({ kind: 'atom', at: atoms++ });
      i += 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      tokens.push({ kind: 'ring', digit: ch, at: atoms - 1 });
      i += 1;
      continue;
    }
    if (ch === '%') {
      tokens.push({ kind: 'ring', digit: s.slice(i, i + 3), at: atoms - 1 });
      i += 3;
      continue;
    }
    i += 1;
  }
  void atomIndexAt;

  const open = new Map();
  const rings = [];
  for (const t of tokens) {
    if (t.kind !== 'ring') continue;
    if (open.has(t.digit)) {
      const start = open.get(t.digit);
      open.delete(t.digit);
      rings.push(Math.abs(t.at - start) + 1);
    } else {
      open.set(t.digit, t.at);
    }
  }
  return { largestRing: rings.length ? Math.max(...rings) : 0, ringSizes: rings };
}

/* ------------------------------------------------------------------ tool_3 */
export const ELIGIBILITY_RULES = {
  maxRing: 8,
  minLength: 3,
};

/** [tool_3 assign] → (ai_eligibility_1: label categorical) */
export function assignAiEligibility({ structure, availability, largestRing }) {
  const reasons = [];
  let eligibility = 'eligible';
  if (availability === 'in_stock') {
    eligibility = 'already_available';
    reasons.push('target matches the building-block catalog, so no route is needed');
  }
  if (largestRing > ELIGIBILITY_RULES.maxRing) {
    eligibility = 'ineligible';
    reasons.push(
      `largest ring ${largestRing} exceeds the supported maximum of ${ELIGIBILITY_RULES.maxRing}`,
    );
  }
  if (normalize(structure).length < ELIGIBILITY_RULES.minLength) {
    eligibility = 'ineligible';
    reasons.push('target string is too short to decompose');
  }
  if (eligibility === 'eligible') reasons.push('within supported ring size and not already in stock');
  return { eligibility, reasons };
}

/** [tool_3 select] → (route_2) — take the highest-confidence candidate. */
export function selectBestRoute(candidates, confidences) {
  if (!candidates.length) return { index: -1, route: null };
  let best = 0;
  for (let i = 1; i < candidates.length; i++) {
    if ((confidences[i] ?? 0) > (confidences[best] ?? 0)) best = i;
  }
  return { index: best, route: candidates[best] };
}

/* ---------------------------------------------------- process 5 tool chain */

/**
 * Abstract disconnection templates. `prior` is a fixed template weight used by
 * the evaluate step; it is a UI stand-in, not a chemical feasibility estimate.
 */
export const TEMPLATES = [
  {
    id: 'split_at_heteroatom',
    label: 'split at heteroatom',
    prior: 0.78,
    applies: (s) => /[NOS]/i.test(s),
    split: (s) => {
      const idx = [...s].findIndex((c) => /[NOS]/i.test(c));
      const cut = Math.max(1, idx);
      return [s.slice(0, cut) || 'C', s.slice(cut) || 'C'];
    },
  },
  {
    id: 'split_at_carbonyl',
    label: 'split at carbonyl',
    prior: 0.71,
    applies: (s) => s.includes('=O'),
    split: (s) => {
      const idx = s.indexOf('=O');
      return [s.slice(0, idx) + 'O', s.slice(idx + 2) || 'C'];
    },
  },
  {
    id: 'detach_ring',
    label: 'detach ring fragment',
    prior: 0.64,
    applies: (s) => /[0-9]/.test(s),
    split: (s) => {
      const first = s.search(/[0-9]/);
      const last = s.lastIndexOf(s[first]);
      const ring = s.slice(Math.max(0, first - 1), last + 1);
      const rest = (s.slice(0, Math.max(0, first - 1)) + s.slice(last + 1)) || 'C';
      return [ring, rest];
    },
  },
  {
    id: 'halve_chain',
    label: 'halve the chain',
    prior: 0.5,
    applies: () => true,
    split: (s) => {
      const mid = Math.max(1, Math.floor(s.length / 2));
      return [s.slice(0, mid), s.slice(mid) || 'C'];
    },
  },
  {
    id: 'trim_terminus',
    label: 'trim terminal fragment',
    prior: 0.42,
    applies: (s) => s.length > 2,
    split: (s) => [s.slice(0, -1), s.slice(-1)],
  },
];

/**
 * [tool_3 extract] → (candidate_steps_1: selection graph)*
 * One candidate step per (selected molecule × applicable template).
 */
export function extractCandidateSteps(route, problematicIds) {
  const steps = [];
  for (const nodeId of problematicIds) {
    const node = route.nodes.find((n) => n.id === nodeId);
    if (!node) continue;
    for (const t of TEMPLATES) {
      if (!t.applies(node.structure)) continue;
      const parts = t.split(node.structure).map(normalize).filter(Boolean);
      if (parts.length < 2) continue;
      steps.push({
        id: `${nodeId}:${t.id}`,
        targetNodeId: nodeId,
        targetStructure: node.structure,
        templateId: t.id,
        label: t.label,
        prior: t.prior,
        reactants: parts,
      });
    }
  }
  return steps;
}

/**
 * [tool_3 compose] → (candidate_plans_1: selection graph)*
 * Combine one candidate step per selected molecule (capped to keep the set small).
 */
export function composeCandidatePlans(candidateSteps, { limit = 24 } = {}) {
  const byNode = new Map();
  for (const s of candidateSteps) {
    if (!byNode.has(s.targetNodeId)) byNode.set(s.targetNodeId, []);
    byNode.get(s.targetNodeId).push(s);
  }
  let plans = [[]];
  for (const group of byNode.values()) {
    const next = [];
    for (const plan of plans) {
      for (const step of group) {
        next.push([...plan, step]);
        if (next.length >= limit * 4) break;
      }
    }
    plans = next;
  }
  return plans
    .filter((p) => p.length)
    .slice(0, limit)
    .map((steps, i) => ({
      id: `plan_${i + 1}`,
      steps,
      newLeaves: steps.flatMap((s) => s.reactants),
    }));
}

export const DEFAULT_PREFERENCES = {
  weights: { feasibility: 0.4, availability: 0.4, brevity: 0.2 },
  strategy: 'balanced',
};

/** [tool_3 evaluate] → (plan_scores_1: evaluation numeric)* */
export function evaluatePlans(plans, preferences = DEFAULT_PREFERENCES) {
  const w = { ...DEFAULT_PREFERENCES.weights, ...(preferences.weights ?? {}) };
  const total = (w.feasibility + w.availability + w.brevity) || 1;
  return plans.map((plan) => {
    const feasibility = mean(plan.steps.map((s) => s.prior));
    const availability = mean(plan.newLeaves.map((r) => (isAvailable(r) ? 1 : 0)));
    const brevity = 1 / (1 + plan.newLeaves.length / 2);
    const score =
      (w.feasibility * feasibility + w.availability * availability + w.brevity * brevity) / total;
    return {
      planId: plan.id,
      score: round(score),
      components: {
        feasibility: round(feasibility),
        availability: round(availability),
        brevity: round(brevity),
      },
      availableLeaves: plan.newLeaves.filter(isAvailable),
    };
  });
}

/** [tool_3 rank] → (ranked_plans_1: selection graph)* */
export function rankPlans(plans, scores) {
  const byId = new Map(scores.map((s) => [s.planId, s]));
  return [...plans]
    .sort((a, b) => (byId.get(b.id)?.score ?? 0) - (byId.get(a.id)?.score ?? 0))
    .map((p, i) => ({ ...p, rank: i + 1, score: byId.get(p.id)?.score ?? 0 }));
}

/** Apply a chosen plan to the working route: [human modify] → (route_2) */
export function applyPlan(route, plan) {
  const nodes = route.nodes.map((n) => ({ ...n }));
  const steps = route.steps.map((s) => ({ ...s }));
  let counter = nodes.length;
  for (const cs of plan.steps) {
    // drop any existing step that already produces this node
    const existing = steps.findIndex((s) => s.productId === cs.targetNodeId);
    if (existing !== -1) {
      const orphan = steps[existing].reactantIds;
      steps.splice(existing, 1);
      pruneOrphans(nodes, steps, orphan);
    }
    const reactantIds = cs.reactants.map((structure) => {
      const id = `n${counter++}`;
      nodes.push({
        id,
        structure,
        role: 'precursor',
        availability: isAvailable(structure) ? 'in_stock' : 'not_in_stock',
      });
      return id;
    });
    steps.push({
      id: `s${steps.length + 1}`,
      productId: cs.targetNodeId,
      reactantIds,
      label: cs.label,
      source: 'revision',
    });
  }
  return { ...route, nodes, steps };
}

function pruneOrphans(nodes, steps, ids) {
  for (const id of ids) {
    const used = steps.some((s) => s.reactantIds.includes(id) || s.productId === id);
    if (used) continue;
    const idx = nodes.findIndex((n) => n.id === id);
    if (idx !== -1) nodes.splice(idx, 1);
  }
}

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}
function round(x) {
  return Math.round(x * 1000) / 1000;
}
