import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.ts';
import {
  SVG_SYSTEM, generatePrompt, modifyPrompt,
  EXPAND_SYSTEM, expandPrompt, CAPTION_SYSTEM, captionPrompt,
} from './prompts.ts';
import { sanitizeSvg, SvgValidationError } from '../src/svg.ts';
import type { GenerateRequest, ModifyRequest } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));

const clampSize = (n: unknown) => Math.max(16, Math.min(2000, Math.round(Number(n) || 0)));

/** Calls model_1 and validates the SVG; one retry when the output is not a usable SVG. */
async function svgFromModel(prompt: string, w: number, h: number): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel('model_1', SVG_SYSTEM, attempt ? `${prompt}\n\nYour previous reply was not a valid SVG. Reply with only the <svg> element.` : prompt);
    try { return sanitizeSvg(text, w, h); } catch (e) { last = e; if (!(e instanceof SvgValidationError)) throw e; }
  }
  throw last;
}

// model_1 generate~ (r6 → r7, r11 → r12, r30 → r31)
app.post('/api/generate-image', async (req, res) => {
  try {
    const body = req.body as GenerateRequest;
    if (!body?.prompt?.trim()) return res.status(400).json({ error: 'prompt is required' });
    const w = clampSize(body.width), h = clampSize(body.height);
    const svg = await svgFromModel(generatePrompt({ ...body, width: w, height: h }), w, h);
    res.json({ svg });
  } catch (e) { res.status(502).json({ error: String((e as Error).message ?? e) }); }
});

// model_1 modify~ (r16 → r17, r21 → r22, r26 → r27, r34 → r35, r39 → r40, r42 → r7)
app.post('/api/modify-image', async (req, res) => {
  try {
    const body = req.body as ModifyRequest;
    if (!body?.svg || !body.operation) return res.status(400).json({ error: 'svg and operation are required' });
    if (['sketch-edit', 'move', 'resize'].includes(body.operation) && !body.region) return res.status(400).json({ error: 'region is required' });
    if (['move', 'resize'].includes(body.operation) && !body.target) return res.status(400).json({ error: 'target is required' });
    const w = clampSize(body.width), h = clampSize(body.height);
    const svg = await svgFromModel(modifyPrompt({ ...body, width: w, height: h }), w, h);
    res.json({ svg });
  } catch (e) { res.status(502).json({ error: String((e as Error).message ?? e) }); }
});

// model_2 expand~ (r2 + r3 → r50)
app.post('/api/expand-prompts', async (req, res) => {
  try {
    const { contentPrompts = [], stylePrompts = [] } = req.body as { contentPrompts?: string[]; stylePrompts?: string[] };
    if (!contentPrompts.length && !stylePrompts.length) return res.status(400).json({ error: 'add at least one prompt' });
    const text = await callModel('model_2', EXPAND_SYSTEM, expandPrompt(contentPrompts, stylePrompts));
    res.json({ prompt: text.trim() });
  } catch (e) { res.status(502).json({ error: String((e as Error).message ?? e) }); }
});

// model_3 extract (r7 → r51)
app.post('/api/caption', async (req, res) => {
  try {
    const { svg } = req.body as { svg?: string };
    if (!svg) return res.status(400).json({ error: 'svg is required' });
    const text = await callModel('model_3', CAPTION_SYSTEM, captionPrompt(svg));
    res.json({ caption: text.trim() });
  } catch (e) { res.status(502).json({ error: String((e as Error).message ?? e) }); }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
