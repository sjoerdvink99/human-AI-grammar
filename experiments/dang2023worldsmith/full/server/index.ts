import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.js';
import { buildPrompt } from './prompts.js';
import { extractFragment, extractSvg, OutputError } from './svg.js';
import type { ModelRequestBody, ModelResponse } from '../src/types.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(root, 'data', 'project.json');
const PORT = Number(process.env.PORT || 8787);

const app = express();
app.use(express.json({ limit: '50mb' }));

// ---- persistence ----
app.get('/api/project', async (_req, res) => {
  try {
    res.type('json').send(await fs.readFile(DATA, 'utf8'));
  } catch {
    res.json(null);
  }
});
app.put('/api/project', async (req, res) => {
  await fs.mkdir(path.dirname(DATA), { recursive: true });
  const tmp = DATA + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(req.body));
  await fs.rename(tmp, DATA);
  res.json({ ok: true });
});

// ---- input validation per operation ----
const REQUIRED: Record<ModelRequestBody['op'], string[]> = {
  'generate-tile': ['scenePrompt'],
  'generate-from-sketch': ['sketchPrompt', 'sketchSvg'],
  'modify-with-sketch': ['tileSvg', 'sketchSvg'],
  'modify-regions': ['tileSvg', 'regions'],
  'modify-branch': ['tileSvg', 'scenePrompt'],
  'generate-asset': ['assetPrompt'],
  'blend-asset': ['tileSvg', 'assetSvg', 'placement', 'border', 'blendPrompt'],
  'compose-world': ['tiles', 'blendMask', 'blendPrompt'],
};

function validate(body: ModelRequestBody): string | null {
  const req = REQUIRED[body?.op];
  if (!req) return `unknown operation ${body?.op}`;
  for (const k of req) {
    const v = (body as unknown as Record<string, unknown>)[k];
    if (v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) return `missing ${k}`;
  }
  if (body.op === 'modify-regions' && body.regions.some((r) => !r.description.trim() || !r.mask.rects.length))
    return 'every region needs a description and a painted area';
  if (body.op === 'blend-asset' && !body.border.rects.length) return 'paint the border area around the asset first';
  return null;
}

// ---- every model operation: one endpoint, one prompt per op ----
app.post('/api/model', async (req, res) => {
  const body = req.body as ModelRequestBody;
  const problem = validate(body);
  if (problem) return res.status(400).json({ error: problem });
  const built = buildPrompt({ ...body, variation: body.variation ?? 0, of: body.of ?? 1 });
  // one retry when the output fails validation
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ system: built.system, prompt: built.prompt, role: built.role });
      const svg = built.output === 'image' ? extractSvg(text, built.width, built.height) : extractFragment(text);
      const out: ModelResponse = { svg, kind: built.output };
      return res.json(out);
    } catch (e) {
      if (e instanceof OutputError && attempt === 0) {
        console.warn(`[model:${built.role}] invalid output, retrying: ${e.message}`);
        continue;
      }
      return res.status(502).json({ error: (e as Error).message });
    }
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
