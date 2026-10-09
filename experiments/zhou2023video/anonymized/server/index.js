import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { PATHS } from './paths.js';
import { ensureSeedAssets, CATEGORIES, PALETTES } from './assets.js';
import { listGallery, listCatalog, getLikes, setLikes, addCatalogItem, addGalleryItem, samplePhotos, uploadedPhoto, listRuns } from './store.js';
import { startRun, getRun, retryFrom, setVerdict, STEPS, STYLE_DIMS } from './pipeline.js';
import { paletteOfImage } from './tools.js';

await ensureSeedAssets();

const app = express();
const upload = multer({ dest: path.join(PATHS.data, 'tmp'), limits: { fileSize: 15 * 1024 * 1024 } });
app.use(express.json());
app.use('/data', express.static(PATHS.data));
app.use(express.static(path.join(PATHS.root, 'public')));

// Never send local file paths to the browser.
const clean = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'path' ? undefined : x)));
const wrap = (fn) => async (req, res) => {
  try { res.json(clean(await fn(req, res))); } catch (e) { res.status(400).json({ error: e.message }); }
};

/** Normalise an uploaded image to PNG (models and compositing both read PNG). */
async function toPng(tmp, dir, maxSide) {
  const name = crypto.randomBytes(6).toString('hex') + '.png';
  const out = path.join(dir, name);
  try {
    await sharp(tmp).rotate().resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#f4f4f2' }).png().toFile(out);
  } finally { fs.rmSync(tmp, { force: true }); }
  return { name, out };
}

app.get('/api/meta', wrap(() => ({ categories: CATEGORIES, palettes: PALETTES, steps: STEPS, styleDims: STYLE_DIMS })));

// Process 1: r1 gallery and human_1 select -> r2
app.get('/api/gallery', wrap(() => ({ items: listGallery(), likes: getLikes() })));
app.put('/api/likes', wrap((req) => ({ likes: setLikes(Array.isArray(req.body.ids) ? req.body.ids : []) })));
app.post('/api/gallery', upload.single('image'), wrap(async (req) => {
  if (!req.file) throw new Error('no image');
  const { name } = await toPng(req.file.path, PATHS.gallery, 600);
  const item = { id: 'g-u-' + name.slice(0, 8), file: name, name: String(req.body.name || 'uploaded garment').slice(0, 60) };
  addGalleryItem(item);
  return item;
}));

// r5 catalog
app.get('/api/catalog', wrap(() => ({ items: listCatalog() })));
app.post('/api/catalog', upload.single('image'), wrap(async (req) => {
  if (!req.file) throw new Error('no image');
  if (!CATEGORIES.includes(req.body.category)) { fs.rmSync(req.file.path, { force: true }); throw new Error('category must be one of ' + CATEGORIES.join(', ')); }
  const { name, out } = await toPng(req.file.path, PATHS.catalog, 600);
  const item = { id: 'c-u-' + name.slice(0, 8), file: name, category: req.body.category, palette: await paletteOfImage(out), name: String(req.body.name || 'uploaded ' + req.body.category).slice(0, 60) };
  addCatalogItem(item);
  return item;
}));

// r3 photos
app.get('/api/photos', wrap(() => {
  const ups = fs.readdirSync(PATHS.uploads).filter((f) => f.endsWith('.png')).map((f) => uploadedPhoto(f));
  return { items: [...samplePhotos(), ...ups] };
}));
app.post('/api/photos', upload.single('image'), wrap(async (req) => {
  if (!req.file) throw new Error('no image');
  const { name } = await toPng(req.file.path, PATHS.uploads, 900);
  return uploadedPhoto(name);
}));

function resolvePhoto(id) {
  if (typeof id !== 'string') return null;
  if (id.startsWith('sample:')) return samplePhotos().find((p) => p.id === id) || null;
  if (id.startsWith('upload:')) return uploadedPhoto(id.slice(7));
  return null;
}

// Process 2
app.post('/api/runs', wrap((req) => {
  const r3 = resolvePhoto(req.body.photoId);
  if (!r3) throw new Error('choose a photo (r3) first');
  return startRun({ r3, r4: req.body.r4 });
}));
app.get('/api/runs', wrap(() => ({ items: listRuns().map((r) => ({ id: r.id, createdAt: r.createdAt, r4: r.r4, r8: r.r8, r9: r.r9, r16: r.r16, r17: r.r17, r3: r.r3 })) })));
app.get('/api/runs/:id', wrap((req) => {
  const run = getRun(req.params.id);
  if (!run) throw new Error('no such run');
  return run;
}));
app.post('/api/runs/:id/retry', wrap((req) => retryFrom(req.params.id, Number(req.body.step))));
app.post('/api/runs/:id/verdict', wrap((req) => setVerdict(req.params.id, req.body.verdict)));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}  (data in ${PATHS.data})`));
