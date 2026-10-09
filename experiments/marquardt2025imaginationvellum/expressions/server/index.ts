import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { callModel } from './model.ts';
import {
  SKETCHER_SYSTEM, generatePrompt, modifyPrompt, EXPANDER_SYSTEM, expandPrompt, ANALYST_SYSTEM, analyzePrompt,
} from './prompts.ts';
import { extractSvg } from '../src/svgutil.ts';
import type { GenerateKind, ModifyKind } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '4mb' }));

const GENERATE_KINDS: GenerateKind[] = ['region', 'semantic', 'stamp'];
const MODIFY_KINDS: ModifyKind[] = ['transform', 'variation', 'style', 'lens', 'remix', 'redraw'];

/** model_1 call returning validated SVG; one retry when the output fails validation. */
async function sketch(prompt: string): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({
      role: 'model_1',
      system: SKETCHER_SYSTEM,
      prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was not a valid SVG (${String(lastErr)}). Answer with one <svg> element only.`,
    });
    try {
      return extractSvg(text);
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  throw new Error(String(lastErr));
}

// model_1 generate~ (P2 region, P3 semantic, P7 stamp)
app.post('/api/generate', async (req, res) => {
  const { kind, request } = req.body ?? {};
  if (!GENERATE_KINDS.includes(kind) || !request) return res.status(400).json({ error: 'bad request' });
  try {
    res.json({ svg: await sketch(generatePrompt(kind, request)) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// model_1 modify~ (P4 transform, P5 variation, P6 style, P8 lens, P9 remix, P10 redraw)
app.post('/api/modify', async (req, res) => {
  const { kind, request } = req.body ?? {};
  if (!MODIFY_KINDS.includes(kind) || !request) return res.status(400).json({ error: 'bad request' });
  try {
    res.json({ svg: await sketch(modifyPrompt(kind, request)) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// model_2 expand~ (P13)
app.post('/api/expand', async (req, res) => {
  const { globalTags = [], localTags = [] } = req.body ?? {};
  if (!globalTags.length && !localTags.length) return res.status(400).json({ error: 'add some tags first' });
  try {
    const text = await callModel({ role: 'model_2', system: EXPANDER_SYSTEM, prompt: expandPrompt(globalTags, localTags) });
    res.json({ augmentedPrompt: text.trim() });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// model_3 extract (P14)
app.post('/api/analyze', async (req, res) => {
  const { svg } = req.body ?? {};
  if (typeof svg !== 'string') return res.status(400).json({ error: 'bad request' });
  try {
    const text = await callModel({ role: 'model_3', system: ANALYST_SYSTEM, prompt: analyzePrompt(svg) });
    res.json({ analysis: text.trim() });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
