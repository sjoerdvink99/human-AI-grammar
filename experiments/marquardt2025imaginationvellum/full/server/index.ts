import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { callModel } from './model.ts';
import { extractSvg, InvalidSvgError } from './svg.ts';
import {
  MODEL1_SYSTEM,
  model1Prompt,
  MODEL2_SYSTEM,
  model2ExpandPrompt,
  MODEL3_SYSTEM,
  MODEL3_EXTRACT_PROMPT,
} from './prompts.ts';
import type { GenRequest } from '../shared/types.ts';
import { STYLE_CHOICES } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '40mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

function validateRequest(body: unknown): GenRequest {
  const r = body as GenRequest;
  if (!r || (r.op !== 'generate' && r.op !== 'modify')) throw new Error('request.op must be generate or modify');
  if (typeof r.prompt !== 'string') throw new Error('request.prompt must be a string');
  if (r.style && !STYLE_CHOICES.includes(r.style)) throw new Error(`unknown style ${r.style}`);
  if (r.op === 'modify' && !r.sourceImage) throw new Error('modify requests need a source image');
  if (r.op === 'generate' && !r.prompt.trim() && !r.sourceImage) throw new Error('generate needs a prompt or a source');
  return r;
}

/** model_1 generate / modify: one generation request in, one validated SVG sketch out. */
app.post('/api/model1', async (req, res) => {
  try {
    const request = validateRequest(req.body?.request);
    const images: { name: string; dataUrl: string }[] = [];
    if (request.sourceImage) images.push({ name: 'source', dataUrl: request.sourceImage });
    if (request.styleImage) images.push({ name: 'style_reference', dataUrl: request.styleImage });
    let lastErr: unknown;
    // generative output is validated; one automatic retry on invalid SVG
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await callModel({ role: 'model_1', system: MODEL1_SYSTEM, prompt: model1Prompt(request), images });
        res.json({ svg: extractSvg(text) });
        return;
      } catch (e) {
        lastErr = e;
        if (!(e instanceof InvalidSvgError)) break;
      }
    }
    throw lastErr;
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** model_2 expand: global + local tags → augmented prompt. */
app.post('/api/model2/expand', async (req, res) => {
  try {
    const globalTags: string[] = req.body?.globalTags ?? [];
    const localTags: string[] = req.body?.localTags ?? [];
    if (!globalTags.length && !localTags.length) throw new Error('no tags to expand');
    const text = await callModel({ role: 'model_2', system: MODEL2_SYSTEM, prompt: model2ExpandPrompt(globalTags, localTags) });
    res.json({ augmented: text.trim() });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** model_3 extract: sketch image → text analysis including handwriting. */
app.post('/api/model3/extract', async (req, res) => {
  try {
    const image: string = req.body?.image;
    if (!image) throw new Error('image required');
    const text = await callModel({
      role: 'model_3',
      system: MODEL3_SYSTEM,
      prompt: MODEL3_EXTRACT_PROMPT,
      images: [{ name: 'sketch', dataUrl: image }],
    });
    res.json({ analysis: text.trim() });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

const dist = path.resolve('dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
