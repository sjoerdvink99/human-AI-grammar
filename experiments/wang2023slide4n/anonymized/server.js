import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runProcess2 } from './src/process2.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/samples', express.static(path.join(root, 'samples')));

// Process 2 — streams one NDJSON event per transformation, then the result.
app.post('/api/generate', async (req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson');
  const emit = (ev) => res.write(JSON.stringify(ev) + '\n');
  try {
    const result = await runProcess2(req.body, emit);
    emit({ type: 'result', ...result });
  } catch (e) {
    emit({ type: 'error', message: e.message });
  }
  res.end();
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Notebook → Slides running at http://localhost:${port}`));
