import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as ops from './prompts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '5mb' }));

// p5.js for the execution sandbox (tool_2 execute)
app.get('/vendor/p5.min.js', (_req, res) => res.sendFile(path.join(root, 'node_modules/p5/lib/p5.min.js')));

const route = (name, fn) =>
  app.post(`/api/${name}`, async (req, res) => {
    const t0 = Date.now();
    try {
      const result = await fn(req.body || {});
      console.log(`[model] ${name} ok in ${Date.now() - t0} ms`);
      res.json(result);
    } catch (e) {
      console.error(`[model] ${name} failed:`, e.message);
      res.status(500).json({ error: e.message });
    }
  });

route('modify', ops.modifyCode); // P2, P13, P14  [model modify]~
route('autocomplete', ops.autocomplete); // P3  [model generate]~
route('semantic-map', ops.semanticMap); // P4  [model generate]~
route('semantic-code', ops.semanticCode); // P4  [model generate]~
route('merge-prompt', ops.mergePrompt); // P10 [model generate]~
route('merge-code', ops.mergeCode); // P10 [model generate]~
route('extract', ops.extractElement); // P11 [model extract]~
route('compare', ops.compare); // P12 [model extract]~

const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
