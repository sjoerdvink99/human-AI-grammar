import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generateCandidates, generateFromReference, modifyRegion } from './operations.js';
import { checkSvg, viewBoxSize } from './svg.js';
import { validateRegion, validateSettings, type ImageArtifact } from '../shared/types.js';

const app = express();
app.use(express.json({ limit: '5mb' }));

function text(v: unknown, name: string, max = 2000): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} is required`);
  if (v.length > max) throw new Error(`${name} is too long`);
  return v.trim();
}

function image(v: unknown, name: string): ImageArtifact {
  const o = (v ?? {}) as Partial<ImageArtifact>;
  if (typeof o.svg !== 'string') throw new Error(`${name} must contain an svg`);
  const size = viewBoxSize(o.svg) ?? { width: Number(o.width), height: Number(o.height) };
  if (!(size.width > 0 && size.height > 0)) throw new Error(`${name} has no size`);
  const checked = checkSvg(o.svg, size.width, size.height);
  return { id: String(o.id ?? 'img'), title: String(o.title ?? 'Image'), ...checked };
}

const wrap =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(e);
      res.status(400).json({ error: (e as Error).message });
    }
  };

// Process 1 — [model generate]~ : r1 + r2 -> r3*
app.post('/api/generate', wrap(async (b) => {
  const out = await generateCandidates(text(b.prompt, 'prompt'), validateSettings(b.settings));
  if (out.candidates.length === 0) throw new Error(`all candidates failed: ${out.errors.join('; ')}`);
  return out;
}));

// Process 2 — [model generate]~ : r5 + r6 + r7 -> r8
app.post('/api/reference', wrap(async (b) => {
  const strength = Number(b.strength);
  if (!(strength >= 0 && strength <= 1)) throw new Error('strength must be between 0 and 1');
  return { result: await generateFromReference(image(b.reference, 'reference'), text(b.prompt, 'prompt'), strength) };
}));

// Process 3 — [model modify]~ : r8 + r9 + r10 -> r8
app.post('/api/edit', wrap(async (b) => {
  const img = image(b.image, 'image');
  return { result: await modifyRegion(img, validateRegion(b.region, img), text(b.instruction, 'instruction')) };
}));

// Validates an uploaded SVG used as r5.
app.post('/api/import', wrap(async (b) => ({ image: image(b.image, 'image') })));

const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
