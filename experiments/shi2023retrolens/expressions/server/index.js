/**
 * HTTP surface. One endpoint per non-human transformation in design.json.
 *
 *  POST /api/p1/match              process 1 · [tool_1 match]
 *  POST /api/p1/largest-ring       process 1 · [tool_2 extract]
 *  POST /api/p1/eligibility        process 1 · [tool_3 assign]
 *  POST /api/p1/triage             process 1 · all three, in order
 *  POST /api/p2/generate           process 2 · [model generate]~
 *  POST /api/p2/select             process 2 · [tool_3 select]
 *  POST /api/p5/revisions          process 5 · [tool_3 extract|compose|evaluate|rank]
 *  POST /api/p5/apply              process 5 · [human modify] (server-side graph edit)
 *
 * Human transformations (process 3, 4, 5 selections, 6) happen in the client.
 */
import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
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
  DEFAULT_PREFERENCES,
} from './tools.js';
import { generateAiRoutes, DEFAULT_CONSTRAINTS } from './model.js';

const here = dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '4mb' }));

const wrap = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(err.status ?? 500).json({ error: err.message, detail: err.detail });
  });
};

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, provider: process.env.MODEL_PROVIDER ?? 'claude-cli' }),
);

app.get('/api/design', (_req, res) => {
  const p = join(here, '..', 'design.json');
  if (!existsSync(p)) return res.status(404).json({ error: 'design.json not found' });
  res.json(JSON.parse(readFileSync(p, 'utf8')));
});

/* ------------------------------------------------------------- process 1 */
app.post(
  '/api/p1/match',
  wrap((req, res) => res.json(matchAvailability(req.body?.product_1))),
);

app.post(
  '/api/p1/largest-ring',
  wrap((req, res) => res.json(extractLargestRing(req.body?.product_1))),
);

app.post(
  '/api/p1/eligibility',
  wrap((req, res) =>
    res.json(
      assignAiEligibility({
        structure: req.body?.product_1,
        availability: req.body?.availability_1,
        largestRing: req.body?.largest_ring_1,
      }),
    ),
  ),
);

app.post(
  '/api/p1/triage',
  wrap((req, res) => {
    const product_1 = String(req.body?.product_1 ?? '').trim();
    if (!product_1) {
      res.status(400).json({ error: 'product_1 is required' });
      return;
    }
    const match = matchAvailability(product_1);
    const ring = extractLargestRing(product_1);
    const elig = assignAiEligibility({
      structure: product_1,
      availability: match.availability,
      largestRing: ring.largestRing,
    });
    res.json({
      product_1,
      availability_1: match.availability,
      availability_detail: match,
      largest_ring_1: ring.largestRing,
      ring_sizes: ring.ringSizes,
      ai_eligibility_1: elig.eligibility,
      eligibility_reasons: elig.reasons,
    });
  }),
);

/* ------------------------------------------------------------- process 2 */
app.post(
  '/api/p2/generate',
  wrap(async (req, res) => {
    const { route_1, product_1, ai_eligibility_1, route_constraints_1 } = req.body ?? {};
    if (!route_1?.nodes?.length) {
      res.status(400).json({ error: 'route_1 with at least the target node is required' });
      return;
    }
    const constraints = { ...DEFAULT_CONSTRAINTS, ...(route_constraints_1 ?? {}) };
    const out = await generateAiRoutes({
      route: route_1,
      product: product_1,
      eligibility: ai_eligibility_1,
      constraints,
    });
    const picked = selectBestRoute(out.aiRoutes, out.routeConfidences);
    res.json({
      ai_routes_1: out.aiRoutes,
      route_confidences_1: out.routeConfidences,
      rejected: out.rejected,
      selected_index: picked.index,
      route_2: picked.route,
      prompt_chars: out.promptChars,
    });
  }),
);

app.post(
  '/api/p2/select',
  wrap((req, res) => {
    const { ai_routes_1 = [], route_confidences_1 = [] } = req.body ?? {};
    const picked = selectBestRoute(ai_routes_1, route_confidences_1);
    res.json({ selected_index: picked.index, route_2: picked.route });
  }),
);

/* ------------------------------------------------------------- process 5 */
app.post(
  '/api/p5/revisions',
  wrap((req, res) => {
    const {
      route_2,
      problematic_molecules_1 = [],
      ranking_preferences_1 = DEFAULT_PREFERENCES,
    } = req.body ?? {};
    if (!route_2?.nodes?.length) {
      res.status(400).json({ error: 'route_2 is required' });
      return;
    }
    if (!problematic_molecules_1.length) {
      res.status(400).json({ error: 'select at least one molecule first' });
      return;
    }
    const candidate_steps_1 = extractCandidateSteps(route_2, problematic_molecules_1);
    const candidate_plans_1 = composeCandidatePlans(candidate_steps_1);
    const plan_scores_1 = evaluatePlans(candidate_plans_1, ranking_preferences_1);
    const ranked_plans_1 = rankPlans(candidate_plans_1, plan_scores_1);
    res.json({ candidate_steps_1, candidate_plans_1, plan_scores_1, ranked_plans_1 });
  }),
);

app.post(
  '/api/p5/apply',
  wrap((req, res) => {
    const { route_2, chosen_revision_1 } = req.body ?? {};
    if (!route_2 || !chosen_revision_1) {
      res.status(400).json({ error: 'route_2 and chosen_revision_1 are required' });
      return;
    }
    res.json({ route_2: applyPlan(route_2, chosen_revision_1) });
  }),
);

/* ------------------------------------------------------------- static */
const dist = join(here, '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
});
