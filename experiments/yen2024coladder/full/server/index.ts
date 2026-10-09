import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { complete, generateCode, listSteps, match, modifyCode, recommend } from './operations.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

type Handler = (body: any, signal: AbortSignal) => Promise<unknown>;

function route(name: string, handler: Handler) {
  app.post(`/api/${name}`, async (req, res) => {
    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
    const t0 = Date.now();
    try {
      const out = await handler(req.body, ctrl.signal);
      console.log(`[${name}] ok in ${Date.now() - t0} ms`);
      res.json(out);
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== 'aborted') console.warn(`[${name}] failed: ${msg}`);
      if (!res.headersSent && !ctrl.signal.aborted) res.status(502).json({ error: msg });
    }
  });
}

route('generate', generateCode);
route('modify', modifyCode);
route('list-steps', listSteps);
route('complete', complete);
route('recommend', recommend);
route('match', match);

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
