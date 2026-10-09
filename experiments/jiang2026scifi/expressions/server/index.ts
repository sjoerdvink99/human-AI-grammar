// HTTP API: one endpoint per transformation that runs on the server (tool match + model steps).
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, loadTropeDatabase } from './tools/tropeDatabase.ts';
import { matchAdditiveTrope, matchSeedTrope } from './tools/matchTropes.ts';
import * as steps from './model/steps.ts';
import type {
  CombinationSettings,
  ConsistencyFrame,
  MatchedTrope,
  StorylineCandidate,
  StorylineSettings,
  TransformationSettings,
  TropeAttributesPair,
} from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

// ---------- input validation for instruction records ----------
const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const text = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');
const oneOf = <T extends string>(v: unknown, opts: readonly T[], dflt: T): T => (opts.includes(v as T) ? (v as T) : dflt);
const idOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null);

function combinationSettings(v: any): CombinationSettings {
  return {
    context: text(v?.context),
    seedTropeId: idOrNull(v?.seedTropeId),
    additiveTropeId: idOrNull(v?.additiveTropeId),
    additiveStrategy: oneOf(v?.additiveStrategy, ['similar', 'contrasting', 'random'] as const, 'similar'),
    count: clampInt(v?.count, 1, 5, 3),
    guidance: text(v?.guidance, 1000),
  };
}
function transformationSettings(v: any): TransformationSettings {
  return {
    context: text(v?.context),
    seedTropeId: idOrNull(v?.seedTropeId),
    intensity: oneOf(v?.intensity, ['subtle', 'moderate', 'radical'] as const, 'moderate'),
    count: clampInt(v?.count, 1, 5, 3),
    guidance: text(v?.guidance, 1000),
  };
}
function storylineSettings(v: any): StorylineSettings {
  return {
    direction: oneOf(v?.direction, ['continue', 'bridge', 'alternative'] as const, 'continue'),
    count: clampInt(v?.count, 1, 5, 3),
    beats: clampInt(v?.beats, 2, 8, 4),
    guidance: text(v?.guidance, 1000),
    minScore: clampInt(v?.minScore, 1, 5, 4),
    maxRounds: clampInt(v?.maxRounds, 1, 5, 3),
  };
}
function need<T>(v: T | undefined | null, name: string): T {
  if (v === undefined || v === null) throw new HttpError(400, `Missing ${name}`);
  return v;
}

const route = (fn: (body: any) => Promise<unknown> | unknown) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await fn(req.body ?? {}));
  } catch (e) {
    next(e);
  }
};

// trope_database_1
app.get('/api/tropes', (_req, res) => res.json(loadTropeDatabase()));

// ---- Process 2: combination ----
app.post('/api/combination/match-seed', route((b) => {
  const s = combinationSettings(b.settings);
  return matchSeedTrope(s.context, s.seedTropeId, loadTropeDatabase());
}));
app.post('/api/combination/match-additive', route((b) => {
  const s = combinationSettings(b.settings);
  const seed: MatchedTrope = need(b.seedTrope, 'seedTrope');
  return matchAdditiveTrope(seed.trope, s.context, s.additiveStrategy, s.additiveTropeId, loadTropeDatabase(), Number(b.randomSeed) || Date.now());
}));
app.post('/api/combination/extract', route((b) =>
  steps.extractTropeAttributes(need(b.seedTrope, 'seedTrope'), need(b.additiveTrope, 'additiveTrope'), combinationSettings(b.settings)),
));
app.post('/api/combination/generate', route((b) =>
  steps.generateCombinationInspirations(need<TropeAttributesPair>(b.tropeAttributes, 'tropeAttributes'), combinationSettings(b.settings)),
));

// ---- Process 3: transformation ----
app.post('/api/transformation/match-seed', route((b) => {
  const s = transformationSettings(b.settings);
  return matchSeedTrope(s.context, s.seedTropeId, loadTropeDatabase());
}));
app.post('/api/transformation/extract', route((b) =>
  steps.extractImplicitConstraints(need(b.seedTrope, 'seedTrope'), transformationSettings(b.settings)),
));
app.post('/api/transformation/expand', route((b) =>
  steps.expandConstraintChanges(need<string[]>(b.implicitConstraints, 'implicitConstraints'), transformationSettings(b.settings)),
));
app.post('/api/transformation/generate', route((b) =>
  steps.generateTransformationInspirations(need<string[]>(b.constraintChanges, 'constraintChanges'), transformationSettings(b.settings)),
));

// ---- Process 4: storyline ----
app.post('/api/storyline/generate', route((b) =>
  steps.generateStorylineCandidates(need<ConsistencyFrame>(b.consistencyFrame, 'consistencyFrame'), storylineSettings(b.settings)),
));
app.post('/api/storyline/evaluate', route((b) =>
  steps.assessConsistency(
    need<ConsistencyFrame>(b.consistencyFrame, 'consistencyFrame'),
    storylineSettings(b.settings),
    need<StorylineCandidate[]>(b.storylineCandidates, 'storylineCandidates'),
  ),
));

// production: serve the built client
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : 500;
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[api] ${status}: ${message}`);
  res.status(status).json({ error: message });
});

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));
