// System X — HTTP API. Each route implements one transformation of design.json.
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './lib/model.js';
import { translateBrief, generateAspects, composeConcepts, generateCode, composeRevision, N_VARIANTS } from './lib/steps.js';
import { matchPatterns } from './lib/match.js';
import { renderHtml } from './lib/render.js';
import { composeRecord } from './lib/compose.js';

fs.mkdirSync(DATA_DIR, { recursive: true });
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static('public'));
app.use('/data', express.static(DATA_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: DATA_DIR,
    filename: (_req, file, cb) => cb(null, `ref-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname).toLowerCase() || '.png'}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)),
});

const dataPath = (url) => path.join(DATA_DIR, path.basename(String(url || '')));
const route = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    console.error(req.path, e);
    res.status(500).json({ error: e.message });
  }
};

app.get('/api/config', (_req, res) => res.json({ nVariants: N_VARIANTS }));

// P1 [model_1 translate]~  r1 + r2 + r3* -> r4
app.post('/api/translate', upload.array('refImages', 6), route(async (req) => {
  const request = String(req.body.request || '').trim();
  if (!request) throw new Error('request (r1) is required');
  const imagePaths = (req.files || []).map((f) => f.path);
  const brief = await translateBrief({ request, startCode: req.body.startCode || '', imagePaths });
  return { brief, refImages: imagePaths.map((p) => '/data/' + path.basename(p)) };
}));

// P2/P4 [model_2 generate]~  -> r5*
app.post('/api/aspects', route(async (req) => ({ aspects: await generateAspects(req.body.ctx) })));

// P2/P4 [tool_1 match]  r5* -> r6*
app.post('/api/match', route(async (req) => ({ patterns: matchPatterns(req.body.aspects || []) })));

// P2/P4 [model_2 compose]~  -> r7*
app.post('/api/concepts', route(async (req) => ({ concepts: await composeConcepts(req.body.ctx, req.body.aspects || [], req.body.patterns || []) })));

// P2/P4 [model_2 generate]~  -> one item of r8* / r16*
app.post('/api/code', route(async (req) => ({ code: await generateCode(req.body.ctx, req.body.concept, req.body.patterns || []) })));

// P2/P4/P5 [tool_2 execute]  code -> visual (r9/r11/r17/r19) + report (r20)
app.post('/api/render', route(async (req) => renderHtml(String(req.body.code || ''))));

// P3/P4 [model_2 compose]~  -> r14
app.post('/api/revision', route(async (req) => {
  const { ctx, code, image, imageSize, regions = [], comment = '' } = req.body;
  if (!regions.length && !comment.trim()) throw new Error('mark a region (r12) or write a comment (r13) first');
  return { revision: await composeRevision({ ctx, code, imagePath: dataPath(image), imageSize, regions, comment }) };
}));

// P3/P4 [tool_3 compose]  r4 + r10 + r14 -> r15
app.post('/api/record', route(async (req) => ({ record: composeRecord(req.body) })));

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
