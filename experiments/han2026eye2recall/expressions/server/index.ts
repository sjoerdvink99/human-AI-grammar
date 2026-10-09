import express from 'express';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.js';
import { composePrompt, renderPrompt, validateOutput } from './prompts.js';
import type { GenerateRequest, GenerateResponse, PromptKind } from '../src/types.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = path.join(root, '.tmp');
const app = express();
app.use(express.json({ limit: '40mb' }));

// MediaPipe wasm files for tool_1 (gaze feature extraction) are served from node_modules.
app.use('/mediapipe/wasm', express.static(path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm')));

const KINDS: PromptKind[] = ['summary', 'question', 'followup', 'closing'];

function decodeDataUrl(dataUrl: string): { ext: string; buf: Buffer } {
  const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/s.exec(dataUrl);
  if (!m) throw new Error('image must be a base64 data URL (png, jpeg, webp, gif)');
  return { ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf: Buffer.from(m[2], 'base64') };
}

/**
 * tool_2 compose (…_prompt_1) followed by model_1 generate (summary_1 | question_1 | reply_1 | closing_1).
 * Generation is validated; one regeneration is attempted when the output breaks the constraints.
 */
app.post('/api/generate', async (req, res) => {
  const body = req.body as GenerateRequest;
  if (!KINDS.includes(body.kind)) return res.status(400).json({ error: 'unknown kind' });
  if (!body.photo) return res.status(400).json({ error: 'photo required' });
  if (body.kind !== 'closing' && !body.heatmap) return res.status(400).json({ error: 'heatmap required' });
  if ((body.kind === 'followup' || body.kind === 'closing') && !Array.isArray(body.dialogue))
    return res.status(400).json({ error: 'dialogue required' });

  await mkdir(tmpRoot, { recursive: true });
  const dir = await mkdtemp(path.join(tmpRoot, `${body.kind}-`));
  const started = Date.now();
  try {
    const record = composePrompt(body.kind, body.dialogue ?? []);
    const imagePaths: Record<string, string> = {};
    for (const img of record.images) {
      const src = img.label === 'photo' ? body.photo : body.heatmap!;
      const { ext, buf } = decodeDataUrl(src);
      const p = path.join(dir, `${img.label}.${ext}`);
      await writeFile(p, buf);
      imagePaths[img.label] = p;
    }
    const prompt = renderPrompt(record, imagePaths);

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await callModel({
        prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected (${String(lastError)}). Follow the constraints exactly.`,
        imageDir: dir,
      });
      try {
        const text = validateOutput(body.kind, result.text);
        const out: GenerateResponse = { prompt: record, text, model: result.model, ms: Date.now() - started };
        return res.json(out);
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
    res.status(502).json({ error: `model output rejected: ${lastError}`, prompt: record });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

const dist = path.join(root, 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
