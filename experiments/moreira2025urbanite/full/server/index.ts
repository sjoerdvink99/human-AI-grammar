import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import * as model from './model';
import * as tool1 from './orchestrator';
import { DATA_DIRS, cachedOutputs, executeNode } from './executor';
import type { Dataset, Dataflow, Task } from '../src/types';

const app = express();
app.use(express.json({ limit: '60mb' }));

const UPLOADS = DATA_DIRS[1];
fs.mkdirSync(UPLOADS, { recursive: true });

function listDatasets(): Dataset[] {
  const out: Dataset[] = [];
  DATA_DIRS.forEach((dir, i) => {
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!/\.(csv|json)$/i.test(f)) continue;
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      let columns: string[] = [];
      let rows = 0;
      if (f.toLowerCase().endsWith('.csv')) {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        columns = (lines[0] ?? '').split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        rows = Math.max(0, lines.length - 1);
      } else {
        try {
          const arr = JSON.parse(text);
          if (Array.isArray(arr)) {
            rows = arr.length;
            columns = Object.keys(arr[0] ?? {});
          }
        } catch {
          continue;
        }
      }
      out.push({ name: f, source: i === 0 ? 'sample' : 'upload', columns, rows });
    }
  });
  return out;
}

/** wraps a handler: JSON in, JSON out, errors as {error} */
const h = (fn: (body: any) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
  try {
    res.json(await fn(req.body ?? {}));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};

const upstreamIds = (flow: Dataflow, id: string) => flow.edges.filter((e) => e.target === id).map((e) => e.source);

// datasets (uploaded_data)
app.get('/api/datasets', h(() => listDatasets()));
app.post(
  '/api/datasets/upload',
  h(({ name, content }: { name: string; content: string }) => {
    const safe = path.basename(String(name)).replace(/[^\w.\-]/g, '_');
    if (!/\.(csv|json)$/i.test(safe)) throw new Error('Only .csv and .json files are supported.');
    fs.writeFileSync(path.join(UPLOADS, safe), content);
    return { name: safe, datasets: listDatasets() };
  }),
);

// Process 1 — conversational dataflow generation
app.post('/api/p1/expand', h(({ goal }) => model.expandGoal(goal, listDatasets())));
app.post('/api/p1/translate', h(({ task }) => model.translateTaskToSchema(task)));
app.post('/api/p1/evaluate', h(({ schema }) => tool1.evaluateTaskSchema(schema, listDatasets().map((d) => d.name))));
app.post('/api/p1/decompose', h(({ task, schema }) => model.decomposeTask(task, schema, listDatasets())));
app.post(
  '/api/p1/compose',
  h(({ candidate, accepted, task }: { candidate: any; accepted: string[]; task: Task }) => {
    const dataflow = tool1.composeDataflow(candidate, accepted);
    const history = tool1.recordSnapshot(dataflow, task, `Accepted generated dataflow (${accepted.length} nodes)`);
    return { dataflow, history };
  }),
);

// Process 2 / 10 — execution (tool_2)
app.post('/api/execute', h(({ dataflow, nodeId }) => executeNode(dataflow, nodeId)));
app.post('/api/p2/infer-subtasks', h(({ dataflow, nodeIds }) => model.inferSubtasksFromCode(dataflow, cachedOutputs(nodeIds), nodeIds)));
app.post('/api/p2/synthesize-task', h(async ({ dataflow }) => ({ task: await model.synthesizeTaskFromSubtasks(dataflow) })));

// Process 3 — node implementation
app.post(
  '/api/p3/generate',
  h(async ({ dataflow, nodeId }) => ({
    logic: await model.generateNodeLogic(dataflow, nodeId, cachedOutputs(upstreamIds(dataflow, nodeId)), listDatasets()),
  })),
);

// Process 4 — suggestions
app.post('/api/p4/suggest', h(({ dataflow, request }) => model.suggestNextNodes(dataflow, request ?? '', listDatasets())));
app.post(
  '/api/p4/add',
  h(({ dataflow, candidate, task }) => {
    const { dataflow: next, nodeId } = tool1.addSuggestedNode(dataflow, candidate);
    const history = tool1.recordSnapshot(next, task, `Accepted suggestion: ${candidate.label}`);
    return { dataflow: next, nodeId, history };
  }),
);

// Process 5 / 6 — task ⇄ subtasks
app.post('/api/p5/revise-subtasks', h(({ dataflow, task }) => model.reviseSubtasksForTask(dataflow, task)));
app.post('/api/p6/sync-task', h(({ task, dataflow }) => model.syncTaskFromSubtasks(task, dataflow)));

// Process 7 / 8 — subtask ⇄ code
app.post('/api/p7/revise-logic', h(async ({ node }) => ({ logic: await model.reviseLogicFromSubtask(node) })));
app.post('/api/p8/sync-subtask', h(async ({ node, previousLogic, reason }) => ({ subtask: await model.syncSubtaskFromCode(node, previousLogic, reason) })));

// Process 9 — parameters
app.post('/api/p9/extract', h(({ logic }) => tool1.extractParameters(logic ?? '')));
app.post(
  '/api/p9/apply',
  h(({ logic, name, value }) => {
    const next = tool1.applyParameter(logic, name, value);
    return { logic: next, params: tool1.extractParameters(next) };
  }),
);

// Process 10 — output preview
app.post('/api/p10/view', h(({ table, focus }) => tool1.translateOutputView(table, focus)));

// Process 11 — explanations
app.post('/api/p11/explain', h(async ({ dataflow, nodeId, request, lastError }) => ({ explanation: await model.explain(dataflow, nodeId, request, lastError) })));

// Process 12 — provenance
app.get('/api/history', h(() => tool1.loadHistory()));
app.post('/api/history/snapshot', h(({ dataflow, task, action }) => tool1.recordSnapshot(dataflow, task, action)));
app.post('/api/history/restore', h(({ id }) => tool1.restoreRevision(id)));
app.post('/api/history/reset', h(() => tool1.resetHistory()));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
