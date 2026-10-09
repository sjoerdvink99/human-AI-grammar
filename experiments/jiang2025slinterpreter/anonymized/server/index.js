// HTTP surface. Each route is named after the design step it serves.

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDER } from './llm.js';
import { CODE_FEATURES } from './pipeline/extract.js';
import { featureNames } from './pipeline/features.js';
import { validateEdits } from './pipeline/modify.js';
import { SEMANTIC_AXES } from './pipeline/translate.js';
import {
  latestRound,
  revertToRound1,
  roundByNumber,
  roundPayload,
  runProcess1,
  runScenario,
  store,
} from './state.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(ROOT, 'public')));
  app.use('/vendor/d3', express.static(path.join(ROOT, 'node_modules/d3/dist')));

  app.get('/api/status', (req, res) => {
    res.json({
      provider: PROVIDER,
      running: store.running,
      hasPipeline: store.rounds.length > 0,
      rounds: store.rounds.map((round) => ({
        round: round.round,
        version: round.graph.version ?? 1,
        edits: round.graph.edits ?? [],
        rationale: round.graph.rationale ?? '',
        auroc: round.evaluation.rows[0].auroc,
      })),
      log: store.log,
    });
  });

  // Process 1: tool_1 compose, tool_1 extract, model_1 translate, tool_1 compose,
  // model_2 train, model_2 predict, tool_1 evaluate.
  app.post('/api/process1/run', async (req, res) => {
    if (store.running) {
      res.status(409).json({ error: 'the pipeline is already running' });
      return;
    }
    try {
      const round = await runProcess1();
      res.json({ round: roundPayload(round), log: store.log });
    } catch (error) {
      res.status(500).json({ error: error.message, log: store.log });
    }
  });

  // The inputs of process 1, for inspection in the interface.
  app.get('/api/inputs', (req, res) => {
    res.json({
      r1_1: store.r1_1,
      r2_1: store.r2_1,
      r3_1: store.r3_1,
      r4_1: store.r4_1,
      r6_1: store.r6_1,
      r7_1: store.r7_1,
      r8_1: store.r8_1 ? { count: store.r8_1.length, sample: store.r8_1.slice(0, 3) } : null,
    });
  });

  app.get('/api/features', (req, res) => {
    res.json({ r8_1: store.r8_1 ?? [] });
  });

  // Names of the vector components, so the interface can label r6_1, r7_1 and r8_1.
  app.get('/api/schema', (req, res) => {
    res.json({ code: CODE_FEATURES, semantic: SEMANTIC_AXES, node: featureNames() });
  });

  // One round: r5, r9, r10, r11, r12. Processes 2, 3 and 4 all read from here.
  app.get('/api/round/:n', (req, res) => {
    const round = req.params.n === 'latest' ? latestRound() : roundByNumber(req.params.n);
    if (!round) {
      res.status(404).json({ error: 'no such round' });
      return;
    }
    res.json(roundPayload(round));
  });

  // Process 3: human specify -> tool_1 modify -> model_2 train -> model_2 predict -> tool_1 evaluate.
  app.post('/api/process3/scenario', (req, res) => {
    try {
      const round = runScenario(req.body?.r24_1, req.body?.r25_1);
      res.json({ round: roundPayload(round), log: store.log });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/process3/validate', (req, res) => {
    const base = store.rounds[0];
    if (!base) {
      res.status(400).json({ error: 'process 1 has not been run yet' });
      return;
    }
    try {
      res.json({ ok: true, edits: validateEdits(base.graph, req.body?.r24_1) });
    } catch (error) {
      res.status(400).json({ ok: false, error: error.message });
    }
  });

  // Process 3's closing [human select]: back to the state of r5_1.
  app.post('/api/process3/revert', (req, res) => {
    try {
      res.json({ round: roundPayload(revertToRound1()) });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  return app;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const port = Number(process.env.PORT ?? 3000);
  createApp().listen(port, () => {
    console.log(`System X listening on http://localhost:${port}  (model provider: ${PROVIDER})`);
  });
}
