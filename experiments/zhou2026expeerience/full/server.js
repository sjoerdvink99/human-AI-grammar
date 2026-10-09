import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './src/operations.js';
import { composeWorkedExample } from './src/compose.js';
import { saveWorkedExample, listPeerExamplesByTopic, getPeerExample } from './src/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(here, 'public')));

  const route = (fn) => async (req, res) => {
    try {
      res.json(await fn(req.body || {}, req));
    } catch (e) {
      const status = e instanceof ops.ValidationError ? 422 : 502;
      console.error(`[${req.path}]`, e.message);
      res.status(status).json({ error: e.message });
    }
  };

  // process 1 + 3 + 4 model steps
  app.post('/api/context-candidates', route(ops.generateContextCandidates));
  app.post('/api/context-feedback', route(ops.evaluateContext));
  app.post('/api/problem-candidates', route(ops.generateProblemCandidates));
  app.post('/api/table-schemas', route(ops.generateTableSchemas));
  app.post('/api/sample-tables', route(ops.generateSampleTables));
  app.post('/api/code-feedback', route(ops.evaluateSql));
  // process 1 tool compose
  app.post('/api/worked-examples', route(async (body) => ({ workedExample: await saveWorkedExample(composeWorkedExample(body)) })));
  // process 2
  app.get('/api/peer-examples', route(async () => ({ topics: await listPeerExamplesByTopic() })));
  app.get('/api/peer-examples/:id', async (req, res) => {
    const ex = await getPeerExample(req.params.id);
    ex ? res.json({ peerExample: ex }) : res.status(404).json({ error: 'not found' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () =>
    console.log(`System X running at http://localhost:${port} (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`),
  );
}
