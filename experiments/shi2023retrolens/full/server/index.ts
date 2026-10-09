/**
 * HTTP surface of System X. The server is stateless: the representation state of the design lives
 * in the browser store, and each endpoint runs exactly one transformation of one process.
 *
 * POST /api/assess                 process 1   [tool_1 match] + [tool_2 extract] + [tool_3 assign]
 * POST /api/ai-routes              process 2   [model generate]~ then [tool_3 select]
 * POST /api/validate-structure     process 3   SMILES validation for the structure editor
 * POST /api/revisions              process 5   [tool_3 extract/compose/evaluate/rank]
 * GET  /api/depict?smiles=         depiction used by every molecule view
 */
import express from 'express';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { assessMolecule, selectHighestConfidence } from './tools/allocation.js';
import { catalogSize, matchAvailability } from './tools/availability.js';
import { canonicalize, depict, InvalidSmilesError } from './tools/cheminformatics.js';
import { generateAiRoutes } from './model/routePlanner.js';
import { recommendRevisions } from './tools/revision.js';
import { DEFAULT_ROUTE_CONSTRAINTS } from '../shared/types.js';
import type { ProblematicMolecule, RankingPreferences, Route, RouteConstraints } from '../shared/types.js';

const app = express();
app.use(express.json({ limit: '4mb' }));

function fail(res: express.Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : String(err);
  const code = err instanceof InvalidSmilesError ? 422 : status;
  res.status(code).json({ error: message });
}

app.get('/api/health', async (_req, res) => {
  res.json({ ok: true, catalogSize: await catalogSize() });
});

/** Depiction of a molecule, as SVG. */
app.get('/api/depict', async (req, res) => {
  const smiles = String(req.query.smiles ?? '');
  const width = Number(req.query.w ?? 200);
  const height = Number(req.query.h ?? 140);
  try {
    const svg = await depict(smiles, width, height);
    res.type('image/svg+xml').send(svg);
  } catch (err) {
    fail(res, err, 422);
  }
});

/** Process 1 — assess molecule and allocate deconstruction. */
app.post('/api/assess', async (req, res) => {
  const { smiles, name } = req.body ?? {};
  if (typeof smiles !== 'string') return fail(res, new Error('smiles is required'));
  try {
    res.json(await assessMolecule(smiles, typeof name === 'string' ? name : undefined));
  } catch (err) {
    fail(res, err);
  }
});

/** Process 3 — validate what the chemist draws in the structure editor. */
app.post('/api/validate-structure', async (req, res) => {
  const list = Array.isArray(req.body?.smiles) ? req.body.smiles : [];
  try {
    const results = [];
    for (const raw of list) {
      if (typeof raw !== 'string' || !raw.trim()) {
        results.push({ input: String(raw ?? ''), valid: false, error: 'empty' });
        continue;
      }
      try {
        const canonicalSmiles = await canonicalize(raw);
        const { availability_1, entry } = await matchAvailability(raw);
        results.push({
          input: raw,
          valid: true,
          canonicalSmiles,
          availability_1,
          catalogName: entry?.name,
        });
      } catch (err) {
        results.push({ input: raw, valid: false, error: (err as Error).message });
      }
    }
    res.json({ results });
  } catch (err) {
    fail(res, err);
  }
});

/**
 * Process 2 — `[model generate]~` followed by `[tool_3 select]`.
 * The grafting of the selected route onto `route_1` happens in the client, which owns the route
 * state; the server returns the validated collection and which route the tool selected.
 */
app.post('/api/ai-routes', async (req, res) => {
  const { assessment, route, targetNodeId, constraints } = req.body ?? {};
  if (!assessment || !route || typeof targetNodeId !== 'string') {
    return fail(res, new Error('assessment, route and targetNodeId are required'));
  }
  const resolved: RouteConstraints = { ...DEFAULT_ROUTE_CONSTRAINTS, ...(constraints ?? {}) };
  try {
    const result = await generateAiRoutes({
      assessment,
      route: route as Route,
      targetNodeId,
      constraints: resolved,
    });
    const selected = selectHighestConfidence(result.ai_routes_1);
    res.json({ ...result, selectedRouteId: selected?.id ?? null });
  } catch (err) {
    fail(res, err, 502);
  }
});

/** Process 5 — the four `tool_3` steps that recommend revisions. */
app.post('/api/revisions', async (req, res) => {
  const { route, problematicMolecules, rankingPreferences } = req.body ?? {};
  if (!route || !Array.isArray(problematicMolecules)) {
    return fail(res, new Error('route and problematicMolecules are required'));
  }
  try {
    const result = await recommendRevisions(
      route as Route,
      problematicMolecules as ProblematicMolecule[],
      rankingPreferences as RankingPreferences,
    );
    res.json(result);
  } catch (err) {
    fail(res, err, 500);
  }
});

const distDir = fileURLToPath(new URL('../dist/', import.meta.url));
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  // Express 5 path syntax: `{*splat}` is the optional catch-all.
  app.get('/{*splat}', (_req, res) => res.sendFile(`${distDir}index.html`));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`System X server listening on http://localhost:${port}`);
});
