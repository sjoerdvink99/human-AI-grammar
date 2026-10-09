import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/design.json', (_req, res) => res.sendFile(path.join(__dirname, '..', 'design.json')));

// Each route = one [model …] transformation in design.json.
const routes = {
  '/api/p1/extract-sections': ops.extractSections, // P1 [model_1 extract] -> r3*, r4
  '/api/p1/extract-facts': ops.extractFacts, // P1 [model_1 extract] -> r5*, r6*
  '/api/p2/extract-keywords': ops.extractKeywords, // P2 [model_1 extract] -> r7*
  '/api/p2/generate-icon-prompts': ops.generateIconPrompts, // P2 [model_1 generate]~ -> r8*
  '/api/p2/translate-icons': ops.translateIcons, // P2 [model_1 translate] -> r9*
  '/api/p3/generate-style-spec': ops.generateStyleSpec, // P3 [model_1 generate]~ -> r10
  '/api/p3/generate-illustrations': ops.generateIllustrations, // P3 [model_2 generate]~ -> r11*
  '/api/p4/restyle': ops.restyle, // P4 [model_1 generate]~ -> r10, r3 (loop)
};

for (const [route, fn] of Object.entries(routes)) {
  app.post(route, async (req, res) => {
    const t0 = Date.now();
    try {
      const result = await fn(req.body || {});
      console.log(`${route} ok in ${Date.now() - t0}ms`);
      res.json(result);
    } catch (e) {
      console.error(`${route} failed:`, e.message);
      res.status(500).json({ error: e.message });
    }
  });
}

app.get('/api/meta', (_req, res) => res.json({ factTypes: ops.FACT_TYPES, tones: ops.TONES }));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
