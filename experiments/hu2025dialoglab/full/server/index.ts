import express from 'express';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOperation, type ModelOp } from './operations';
import { designs, runs } from './store';

const app = express();
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// conversation designs
app.get('/api/designs', (_req, res) => res.json(designs.list()));
app.get('/api/designs/:id', (req, res) => {
  const d = designs.get(req.params.id);
  d ? res.json(d) : res.status(404).json({ error: 'not found' });
});
app.put('/api/designs/:id', (req, res) => res.json(designs.upsert({ ...req.body, id: req.params.id })));
app.delete('/api/designs/:id', (req, res) => {
  designs.remove(req.params.id);
  res.json({ ok: true });
});

// saved runs
app.get('/api/runs', (_req, res) => res.json(runs.list()));
app.post('/api/runs', (req, res) => res.json(runs.upsert(req.body)));
app.delete('/api/runs/:id', (req, res) => {
  runs.remove(req.params.id);
  res.json({ ok: true });
});

// model operations: one endpoint per [model ...] step
const OPS: ModelOp[] = ['agent_message', 'candidate_messages', 'impromptu_reply', 'autonomous_message', 'analysis_answer'];
app.post('/api/model/:op', async (req, res) => {
  const op = req.params.op as ModelOp;
  if (!OPS.includes(op)) return res.status(400).json({ error: 'unknown op' });
  const { prompt, speakerName } = req.body ?? {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'prompt required' });
  const started = Date.now();
  try {
    const output = await runOperation(op, prompt, speakerName);
    res.json({ output, ms: Date.now() - started });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
