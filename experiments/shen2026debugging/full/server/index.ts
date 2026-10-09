import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { translateIntent, generatePlans, summarizeDocuments, generateSpecs, composeFeedback, contextQuery } from './steps.ts';
import { retrieve } from './kb/vectorstore.ts';
import { composeHistoricalContext } from './context.ts';
import { validateSpec } from './validate.ts';
import type { UploadedImage } from '../shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uploadDir = path.join(root, 'uploads');
const app = express();
app.use(express.json({ limit: '10mb' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname) || '.png'}`),
  }),
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)),
  limits: { fileSize: 8 * 1024 * 1024 },
});

const wrap = (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  const t0 = Date.now();
  try {
    const out = await fn(req);
    console.log(`${req.path} ok ${Date.now() - t0}ms`);
    res.json(out);
  } catch (e) {
    console.error(req.path, e);
    res.status(500).json({ error: (e as Error).message });
  }
};

app.post('/api/upload', upload.array('images', 8), (req, res) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const images: UploadedImage[] = files.map((f) => ({ id: f.filename, name: f.originalname, url: `/uploads/${f.filename}`, path: f.path }));
  res.json({ images });
});

// process 1
app.post('/api/translate', wrap(async (req) => {
  const { question, defectiveSpec, imageIds = [] } = req.body;
  if (!question?.trim()) throw new Error('question is required');
  const paths = (imageIds as string[]).map((id) => path.join(uploadDir, path.basename(id))).filter(existsSync);
  return { intent: await translateIntent(question, defectiveSpec ?? '', paths, uploadDir) };
}));

// processes 2 and 4
app.post('/api/plans', wrap(async (req) => ({ plans: await generatePlans(req.body.context) })));
app.post('/api/retrieve', wrap(async (req) => ({ documents: retrieve(req.body.plans, contextQuery(req.body.context)) })));
app.post('/api/summaries', wrap(async (req) => ({ summaries: await summarizeDocuments(req.body.context, req.body.plans, req.body.documents) })));
app.post('/api/specs', wrap(async (req) => ({ candidates: await generateSpecs(req.body.context, req.body.plans, req.body.documents, req.body.summaries) })));

// processes 3 and 4
app.post('/api/feedback', wrap(async (req) => ({ feedbackIntent: await composeFeedback(req.body.context, req.body.spec, req.body.annotation, req.body.feedbackText) })));
app.post('/api/context', wrap(async (req) => ({ historicalContext: composeHistoricalContext(req.body) })));

app.post('/api/validate', wrap(async (req) => validateSpec(req.body.spec)));

app.use('/uploads', express.static(uploadDir));
app.use('/data', express.static(path.join(root, 'node_modules/vega-datasets/data')));
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
