import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { callModel } from './llm.ts';
import { ANNOTATE_SYSTEM, PURPOSE_SYSTEM, annotatePrompt, purposePrompt } from './prompts.ts';
import { appendHistory, readHistory } from './history.ts';
import { STROKE_TYPES } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '25mb' }));
const TMP = path.resolve('tmp');

const strokeType = z.enum(STROKE_TYPES);
const historyEntry = z.object({
  id: z.string(),
  text: z.string(),
  strokeTypes: z.array(strokeType),
  purpose: z.string().min(1),
  createdAt: z.string(),
});

app.get('/api/history', async (_req, res) => {
  res.json(await readHistory());
});

// P2 tool modify: confirmed_purpose_1 + annotation_history_1 -> annotation_history_2
app.post('/api/history', async (req, res) => {
  const parsed = historyEntry.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  res.json(await appendHistory(parsed.data));
});

// P2 model_1 generate~: annotation_images + annotated_text + stroke_types + history_matches -> purpose_options*
const purposeRequest = z.object({
  annotatedText: z.string(),
  strokeTypes: z.array(strokeType),
  historyMatches: z.array(historyEntry),
  imageDataUrl: z.string().optional(),
});
const purposeResponse = z.object({ purposes: z.array(z.string().min(3).max(200)).min(1).max(5) });

app.post('/api/purposes', async (req, res) => {
  const parsed = purposeRequest.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  const input = parsed.data;
  let imagePath: string | undefined;
  try {
    if (input.imageDataUrl?.startsWith('data:image/png;base64,')) {
      await fs.mkdir(TMP, { recursive: true });
      imagePath = path.join(TMP, `annotation-${crypto.randomUUID()}.png`);
      await fs.writeFile(imagePath, Buffer.from(input.imageDataUrl.split(',')[1], 'base64'));
    }
    const out = await callModel(
      {
        system: PURPOSE_SYSTEM,
        prompt: purposePrompt({ ...input, hasImage: !!imagePath }),
        imagePaths: imagePath ? [imagePath] : undefined,
        model: process.env.PURPOSE_MODEL,
      },
      purposeResponse,
    );
    const purposes = [...new Set(out.purposes.map((p) => p.trim()))].slice(0, 3);
    res.json({ purposes });
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message ?? e) });
  } finally {
    if (imagePath) fs.rm(imagePath, { force: true }).catch(() => {});
  }
});

// P3 model_2 generate~: document_text + confirmed_purpose -> suggested_annotations*
const annotateRequest = z.object({ documentText: z.string().min(1), purpose: z.string().min(1) });
const annotateResponse = z.object({
  annotations: z
    .array(z.object({ quote: z.string().min(1), explanation: z.string().min(1) }))
    .max(30),
});

app.post('/api/annotate', async (req, res) => {
  const parsed = annotateRequest.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
  try {
    const out = await callModel(
      {
        system: ANNOTATE_SYSTEM,
        prompt: annotatePrompt({
          documentText: parsed.data.documentText.slice(0, 120_000),
          purpose: parsed.data.purpose,
          maxAnnotations: 10,
        }),
        model: process.env.ANNOTATE_MODEL,
      },
      annotateResponse,
    );
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message ?? e) });
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
