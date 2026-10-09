import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './prompts';
import { executeFlow } from './executor';

const app = express();
app.use(express.json({ limit: '25mb' }));

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (name: string, fn: Handler) =>
  app.post(`/api/${name}`, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(`[api] ${name}:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// process 1
route('expand', async (b) => ({ task: await P.expandGoal(b.goal) }));
route('schema', async (b) => ({ schema: await P.translateTaskToSchema(b.task) }));
route('decompose', async (b) => ({ flow: await P.decomposeTask(b.task, b.schema, b.check) }));
// process 2
route('describe-nodes', async (b) => ({ subtasks: await P.describeNodes(b.flow, b.outputs, b.datasets) }));
route('compose-manual-task', async (b) => ({ task: await P.composeManualTask(b.flow, b.datasets) }));
// process 3
route('generate-code', async (b) => ({ code: await P.generateCode(b.flow, b.nodeId, b.datasets) }));
// process 4
route('suggest-nodes', async (b) => ({ candidates: await P.suggestNodes(b.flow, b.request, b.datasets) }));
// process 5
route('redecompose', async (b) => ({ subtasks: await P.redecompose(b.flow, b.task, b.datasets) }));
// process 6
route('compose-task', async (b) => ({ task: await P.composeTaskFromSubtasks(b.task, b.subtasks) }));
// process 7
route('modify-code', async (b) => ({ code: await P.modifyCode(b.subtask, b.code) }));
// processes 8, 9
route('describe-code', async (b) => ({ subtask: await P.describeCode(b.subtask, b.code) }));
// process 11
route('explain', async (b) => ({ explanation: await P.explain(b.flow, b.nodeId, b.request, b.datasets) }));
// processes 2, 10: tool_2 execute
route('execute', (b) => ({ results: executeFlow(b.flow, b.datasets, b.targetId) }));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
