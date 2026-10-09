import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import path from 'node:path';
import { mkdirSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Arrangement, Idea, Layout, ReferenceImage } from '../shared/types.ts';
import { getJob, startJob } from './jobs.ts';
import { runProcess1 } from './process1.ts';
import { model2Recommend } from './process2.ts';
import { runProcess4, runProcess5, runProcess6 } from './recombine.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const UPLOADS = path.join(ROOT, 'data', 'uploads');
mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/uploads', express.static(UPLOADS));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const bad = (res: express.Response, msg: string) => res.status(400).json({ error: msg });
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string' && s.trim());

// Process 1: import a reference image → tool_1, model_1, model_2, model_3, tool_2.
app.post('/api/references', upload.single('image'), async (req, res) => {
  if (!req.file) return bad(res, 'image file required');
  const id = randomUUID();
  const dir = path.join(UPLOADS, id);
  mkdirSync(dir);
  const imagePath = path.join(dir, 'reference.png');
  try {
    // Normalize: auto-rotate, cap at 1024px, PNG.
    const info = await sharp(req.file.buffer).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toFile(imagePath);
    const reference: ReferenceImage = {
      id,
      url: `/uploads/${id}/reference.png`,
      name: req.file.originalname,
      width: info.width,
      height: info.height,
    };
    const job = startJob(
      [
        ['tool_1 decompose', 'Splitting image into 9 regions'],
        ['model_1 translate', 'Captioning image and regions'],
        ['model_2 extract', 'Extracting conceptual keywords'],
        ['model_3 extract', 'Segmenting prominent objects'],
        ['tool_2 extract', 'Extracting arrangement'],
      ],
      (track) => runProcess1(reference, imagePath, track),
    );
    res.json(job);
  } catch {
    bad(res, 'could not read image');
  }
});

// Process 2: model_2 expand~.
app.post('/api/recommend', async (req, res) => {
  const { basis, existing } = req.body ?? {};
  if (!isStringArray(basis) || !basis.length) return bad(res, 'basis keywords required');
  try {
    res.json({ keywords: await model2Recommend(basis, isStringArray(existing) ? existing : basis) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

function validArrangement(a: any): a is Arrangement {
  return (
    a && typeof a.aspect === 'number' && Array.isArray(a.boxes) && a.boxes.length > 0 &&
    a.boxes.every((b: any) => ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(b[k])))
  );
}

// Processes 4 and 5: merge selected keywords, with or without a selected arrangement.
app.post('/api/merge', (req, res) => {
  const { mergeKeywords, arrangement } = req.body ?? {};
  if (!isStringArray(mergeKeywords) || mergeKeywords.length < 2) return bad(res, 'select at least two keywords');
  if (arrangement) {
    if (!validArrangement(arrangement)) return bad(res, 'invalid arrangement');
    const job = startJob(
      [
        ['model_4 generate', 'Generating three ideas'],
        ['tool_3 expand', 'Varying the arrangement'],
        ['model_4 match', 'Placing objects in layouts'],
        ['model_5 generate', 'Rendering images'],
        ['model_6 translate', 'Converting to sketches'],
      ],
      (track) => runProcess4(mergeKeywords, arrangement, track),
    );
    return res.json(job);
  }
  const job = startJob(
    [
      ['model_4 generate', 'Generating three ideas'],
      ['model_4 generate layouts', 'Generating object layouts'],
      ['model_5 generate', 'Rendering images'],
      ['model_6 translate', 'Converting to sketches'],
    ],
    (track) => runProcess5(mergeKeywords, track),
  );
  res.json(job);
});

// Process 6: more sketches for a chosen concept.
app.post('/api/more-sketches', (req, res) => {
  const { idea, layoutVariants, usedLayoutIndices, aspect } = req.body ?? {};
  const chosen = idea as Idea;
  if (!chosen?.description || !isStringArray(chosen.objects)) return bad(res, 'idea required');
  if (!Array.isArray(layoutVariants) || !layoutVariants.length) return bad(res, 'layout variants required (process 4 results only)');
  const job = startJob(
    [
      ['tool_3 select', 'Selecting alternate layouts'],
      ['model_4 match', 'Placing objects'],
      ['model_5 generate', 'Rendering images'],
      ['model_6 translate', 'Converting to sketches'],
    ],
    (track) => runProcess6(chosen, layoutVariants as Layout[], Array.isArray(usedLayoutIndices) ? usedLayoutIndices : [], Number(aspect) || 1, track),
  );
  res.json(job);
});

app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'job not found' });
  res.json(job);
});

const dist = path.join(ROOT, 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|uploads).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3021);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
