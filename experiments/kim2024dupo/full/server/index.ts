// tool_3 = Answer Set Programming solver (clingo compiled to WebAssembly).
// The recommender (tool_2) composes logic programs in the browser and posts them here.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import clingo from 'clingo-wasm';

const app = express();
app.use(express.json({ limit: '2mb' }));

export interface SolveResult {
  satisfiable: boolean;
  answerSets: string[][];
  time: number;
  error?: string;
}

/** Run clingo on a program and return every answer set (up to maxModels, 0 = all). */
async function solve(program: string, maxModels: number): Promise<SolveResult> {
  const r: any = await clingo.run(program, maxModels);
  if (r.Result === 'ERROR') {
    return { satisfiable: false, answerSets: [], time: 0, error: r.Error ?? 'clingo error' };
  }
  const witnesses = (r.Call ?? []).flatMap((c: any) => c.Witnesses ?? []);
  return {
    satisfiable: r.Result !== 'UNSATISFIABLE',
    answerSets: witnesses.map((w: any) => w.Value as string[]),
    time: r.Time?.Total ?? 0,
  };
}

// clingo-wasm runs a single module instance; serialize calls.
let queue: Promise<unknown> = Promise.resolve();

app.post('/api/solve', (req, res) => {
  const { program, maxModels = 0 } = req.body ?? {};
  if (typeof program !== 'string') return res.status(400).json({ error: 'program must be a string' });
  const job = queue.then(() => solve(program, Number(maxModels) || 0));
  queue = job.catch(() => undefined);
  job
    .then((r) => res.json(r))
    .catch((e) => res.status(500).json({ error: String(e?.message ?? e) }));
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`[tool_3] ASP solver API on http://localhost:${port}`));
