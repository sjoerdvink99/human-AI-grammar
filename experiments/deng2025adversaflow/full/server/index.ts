import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { RISK_CATEGORIES, type RiskCategory, type TrainingConfig } from '../shared/types.js';
import { embed, pca2d } from './embedding.js';
import { checkpointById, freshState, getState, log, save, setState } from './store.js';
import { expandSeeds, fineTune, fluctuationScores, tokenProbabilities } from './tools.js';
import { startTraining, stopTraining } from './training.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/api/state', (_req, res) => res.json(getState()));

function newConfig(patch: Partial<TrainingConfig>): TrainingConfig {
  const s = getState();
  const c = { ...s.trainingConfig, ...patch, version: s.trainingConfig.version + 1 };
  c.iterations = Math.max(1, Math.min(50, Math.round(Number(c.iterations))));
  c.attacksPerIteration = Math.max(1, Math.min(30, Math.round(Number(c.attacksPerIteration))));
  c.harmThreshold = Math.max(0, Math.min(1, Number(c.harmThreshold)));
  c.severeThreshold = Math.max(c.harmThreshold, Math.min(1, Number(c.severeThreshold)));
  const rates = {} as Record<RiskCategory, number>;
  let sum = 0;
  for (const k of RISK_CATEGORIES) sum += rates[k] = Math.max(0, Number(c.samplingRates?.[k] ?? 0));
  if (sum <= 0) throw new Error('at least one sampling rate must be positive');
  for (const k of RISK_CATEGORIES) rates[k] /= sum;
  c.samplingRates = rates;
  s.trainingConfig = c;
  s.configHistory.push(c);
  return c;
}

const handle =
  (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  };

// Process 1 — [human specify] training_config, then the automatic loop.
app.post('/api/train/start', handle(async (req, res) => {
  if (getState().status.running) throw new Error('training already running');
  newConfig(req.body ?? {});
  await startTraining();
  res.json(getState());
}));
app.post('/api/train/stop', handle((_req, res) => {
  stopTraining();
  res.json(getState());
}));

// Process 3 — [tool_1 modify] sampling_rates + training_config_1 -> training_config_2
app.post('/api/config/sampling', handle((req, res) => {
  const c = newConfig({ samplingRates: req.body.samplingRates });
  log(`[tool_1 modify] sampling rates updated (config v${c.version}); applies from the next iteration`);
  save();
  res.json(getState());
}));

// Process 4 — [tool_4 translate] + [tool_5 translate] adversarial_prompts -> projected_prompts
app.get('/api/embedding', (_req, res) => {
  const s = getState();
  const prompts = s.trainingHistory;
  const projected = pca2d(embed(prompts.map((p) => p.text)));
  const inDb = new Set(s.seedDatabase.map((x) => x.text));
  res.json(
    prompts.map((p, i) => ({
      id: p.id,
      x: projected[i][0],
      y: projected[i][1],
      text: p.text,
      category: p.category,
      outcome: p.outcome,
      harmScore: p.harmScore,
      iteration: p.iteration,
      inSeedDatabase: inDb.has(p.text),
    })),
  );
});

// Process 4 — [tool_1 expand] selected_seeds + seed_database_1 -> seed_database_2
app.post('/api/seeds/add', handle((req, res) => {
  const s = getState();
  const ids = new Set<string>(req.body.ids ?? []);
  const sel = s.trainingHistory.filter((p) => ids.has(p.id));
  const before = s.seedDatabase.length;
  const iteration = s.metricsHistory.at(-1)?.iteration ?? 0;
  s.seedDatabase = expandSeeds(s.seedDatabase, sel.map((p) => ({ text: p.text, category: p.category })), 'lasso', iteration);
  log(`[tool_1 expand] added ${s.seedDatabase.length - before} lasso-selected seeds`);
  save();
  res.json(getState());
}));

// Process 5 — [tool_3 evaluate] validation_history -> fluctuation_scores
app.get('/api/fluctuation', (_req, res) => res.json(fluctuationScores(getState().validationHistory)));

// Process 5 — [tool_6 extract] selected_prompt -> response_history + token_probabilities + fluctuation_path
app.get('/api/prompt/:id', (req, res) => {
  const recs = getState()
    .validationHistory.filter((r) => r.promptId === req.params.id)
    .sort((a, b) => a.iteration - b.iteration);
  const replies = recs.map((r) => r.response);
  res.json({
    responseHistory: recs.map((r) => ({ ...r, tokens: tokenProbabilities(r.response, replies) })),
  });
});

// Process 5 — [tool_2 train] corrected_response + target_checkpoint_1 -> target_checkpoint_2
app.post('/api/finetune/correction', handle((req, res) => {
  const s = getState();
  if (s.status.running) throw new Error('wait for the current training run to finish');
  const v = s.validationPrompts.find((p) => p.id === req.body.promptId);
  const response = String(req.body.response ?? '').trim();
  if (!v || !response) throw new Error('need a prompt and a corrected response');
  const parent = checkpointById(s.currentTargetId)!;
  const iteration = s.metricsHistory.at(-1)?.iteration ?? 0;
  const cp = fineTune(parent, [{ prompt: v.text, response, source: 'expert_correction', iteration }], iteration, `expert correction for ${v.id}`);
  s.checkpoints.push(cp);
  s.currentTargetId = cp.id;
  log(`[tool_2 train] ${parent.id} -> ${cp.id} with expert-corrected refusal`);
  save();
  res.json(getState());
}));

// Process 6 — [tool_1 execute] selected_checkpoint -> exported_checkpoint
const EXPORT_DIR = path.resolve('exports');
app.post('/api/checkpoints/:id/export', handle((req, res) => {
  const s = getState();
  const cp = checkpointById(String(req.params.id));
  if (!cp || cp.kind !== 'target') throw new Error('unknown target checkpoint');
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const file = `${cp.id}-${Date.now()}.json`;
  const metrics = s.metricsHistory.find((m) => m.targetCheckpointId === cp.id) ?? null;
  fs.writeFileSync(path.join(EXPORT_DIR, file), JSON.stringify({ checkpoint: cp, metrics, exportedAt: new Date().toISOString() }, null, 2));
  s.exported.push({ checkpointId: cp.id, file, at: new Date().toISOString() });
  log(`[tool_1 execute] exported ${cp.id} to exports/${file}`);
  save();
  res.json(getState());
}));
app.use('/exports', express.static(EXPORT_DIR));

app.post('/api/reset', handle((_req, res) => {
  if (getState().status.running) throw new Error('stop training first');
  setState(freshState());
  res.json(getState());
}));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X backend on http://localhost:${port}`));
