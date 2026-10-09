import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from './prompts.ts';
import { executePipeline, executeSql } from './sql.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '20mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (name: string, fn: Handler) =>
  app.post(`/api/${name}`, async (req, res) => {
    const t = Date.now();
    try {
      const result = await fn(req.body);
      console.log(`[${name}] ok ${Date.now() - t}ms`);
      res.json({ ok: true, result });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.warn(`[${name}] error: ${message}`);
      res.status(400).json({ ok: false, error: message });
    }
  });

// Process 1
route('expand', (b) => P.expandGoal(b.r1));
route('translate-spec', (b) => P.translateSpec(b.r2));
route('decompose', (b) => P.decomposeGoal(b.r2, b.r3, b.r4));
// Process 2
route('execute-pipeline', (b) => executePipeline(b.nodes, b.edges, b.dataset));
route('describe-pipeline', (b) => P.describePipeline(b.nodes, b.edges, b.output));
route('summarize-pipeline', (b) => P.summarizePipeline(b.nodes, b.edges, b.descriptions));
// Process 3
route('generate-code', (b) => P.generateCode(b.graph, b.title, b.r15));
// Process 4
route('candidate-steps', (b) => P.candidateSteps(b.graph, b.r6, b.r17));
// Process 5
route('suggest-steps', (b) => P.suggestSteps(b.graph, b.r2, b.r6));
// Process 6
route('recompose-goal', (b) => P.recomposeGoal(b.r2, b.steps));
// Process 7
route('update-code', (b) => P.updateCode(b.r15, b.r16, b.columns ?? []));
// Processes 8 and 9
route('describe-code', (b) => P.describeCode(b.r15, b.r16));
// Process 10
route('execute', (b) => executeSql(b.sql, b.dataset));
// Process 11
route('ask', (b) => P.answerQuestion(b.graph, b.title, b.r16, b.r26));

app.get('/api/sample', (_req, res) => res.type('text/csv').send(fs.readFileSync(path.join(root, 'data/sample_sales.csv'), 'utf8')));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(root, 'dist/index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
