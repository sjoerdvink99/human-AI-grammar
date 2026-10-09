import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, newId } from './store.js';
import { normalizeSvg, wrapRaster } from './svg.js';
import { extractAttributes, modifyDesign, checkDesign, suggestEdits, assignFit, FACETS } from './operations.js';
import { validateRegion, validateSpec, validateRatings, VERDICTS, PURPOSES, FORMATS } from './validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = new Store(process.env.DATA_DIR || path.join(root, 'data'), path.join(root, 'samples'));
const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(root, 'public')));

const P = () => store.project;
const current = () => P().versions.find(v => v.id === P().currentVersionId) || null;
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

// ------------------------------------------------------------------ jobs (~ outputs)
const jobs = new Map();
let busy = false;
function startJob(steps, fn) {
  const job = { id: newId(), status: 'running', steps, step: 0, error: null };
  jobs.set(job.id, job);
  busy = true;
  fn(i => { job.step = i; })
    .then(() => { job.status = 'done'; })
    .catch(e => { job.status = 'error'; job.error = e.message; console.error(e); })
    .finally(() => { busy = false; store.save(); });
  return job;
}
app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return bad(res, 'unknown job', 404);
  res.json(job);
});

// ------------------------------------------------------------------ state
app.get('/api/state', (req, res) => res.json({ project: P(), library: store.library, busy, facets: FACETS, purposes: PURPOSES, formats: FORMATS }));

app.post('/api/reset', (req, res) => { store.resetProject(); res.json({ ok: true }); });

// r1 brief, r6 editRequest, r10 refineRequest, r5 region — human-authored fields
app.patch('/api/project', (req, res) => {
  const p = P();
  const b = req.body || {};
  try {
    if ('brief' in b) p.brief = String(b.brief).slice(0, 4000);
    if ('editRequest' in b) p.editRequest = String(b.editRequest).slice(0, 2000);
    if ('refineRequest' in b) p.refineRequest = String(b.refineRequest).slice(0, 2000);
    if ('region' in b) p.region = b.region === null ? null : validateRegion(b.region, p.sourceImage);
    // P1 [human evaluate]: r3* -> r4*
    if ('ratings' in b) p.ratings = validateRatings(b.ratings, p.attributes);
  } catch (e) { return bad(res, e.message); }
  store.save();
  res.json({ project: p });
});

// ------------------------------------------------------------------ P1 start: r2 source image
app.post('/api/source', (req, res) => {
  const { svg, raster, name, libraryId } = req.body || {};
  let image;
  let label = String(name || 'upload').slice(0, 80);
  try {
    if (libraryId) {
      const item = store.library.find(i => i.id === libraryId);
      if (!item) return bad(res, 'unknown library item');
      image = item.svg; label = item.name;
    } else if (svg) image = normalizeSvg(svg);
    else if (raster) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(raster.mime)) return bad(res, 'unsupported image type');
      image = normalizeSvg(wrapRaster(raster.mime, raster.base64, raster.width, raster.height));
    } else return bad(res, 'no image given');
  } catch (e) { return bad(res, 'Invalid image: ' + e.message); }
  if (!libraryId) store.addToLibrary({ name: label, svg: image, origin: 'upload' });
  setSource(image, label);
  res.json({ project: P(), library: store.library });
});

// "process 1 continues from process 2 through r1": new region edit, keep brief, current design as r2
app.post('/api/source/from-current', (req, res) => {
  const v = current();
  if (!v) return bad(res, 'no current design');
  setSource(v.svg, `Design v${v.n}`);
  res.json({ project: P() });
});

function setSource(svg, name) {
  const p = P();
  const keepVersions = p.versions;
  Object.assign(p, { sourceImage: svg, sourceName: name, sourceSetAt: Date.now(), attributes: [], ratings: [], region: null, editRequest: '', compare: null, refineRequest: '' });
  p.versions = keepVersions; // earlier rounds stay available
  store.save();
}

// ------------------------------------------------------------------ P1 [model extract]
app.post('/api/extract', (req, res) => {
  const p = P();
  if (busy) return bad(res, 'another model step is running', 409);
  if (!p.brief.trim()) return bad(res, 'write a brief first');
  if (!p.sourceImage) return bad(res, 'choose a starting image first');
  const job = startJob(['Extracting attributes'], async () => {
    const attributes = await extractAttributes({ brief: p.brief, sourceImage: p.sourceImage });
    p.attributes = attributes;
    p.ratings = attributes.map(a => ({ ...a, importance: null }));
  });
  res.json({ jobId: job.id });
});

// ------------------------------------------------------------------ P1 [model modify]~ -> evaluate -> generate
app.post('/api/modify', (req, res) => {
  const p = P();
  if (busy) return bad(res, 'another model step is running', 409);
  if (!p.sourceImage) return bad(res, 'no starting image');
  if (!p.ratings.length || p.ratings.some(r => r.importance == null)) return bad(res, 'rate every attribute first');
  if (!p.region) return bad(res, 'select a region on the image first');
  if (!p.editRequest.trim()) return bad(res, 'describe the edit first');
  const input = { brief: p.brief, ratings: p.ratings, baseSvg: p.sourceImage, region: p.region, request: p.editRequest };
  const job = startJob(['Editing the region', 'Checking attributes', 'Suggesting next edits'], async step => {
    const version = await runRound(input, step, { kind: 'region', parentId: null });
    p.currentVersionId = version.id;
    p.compare = null;
    store.addToLibrary({ name: `Design v${version.n}`, svg: version.svg, origin: 'design' });
  });
  res.json({ jobId: job.id });
});

// ------------------------------------------------------------------ P2 [model modify]~ -> evaluate -> generate
app.post('/api/refine', (req, res) => {
  const p = P();
  if (busy) return bad(res, 'another model step is running', 409);
  const base = p.compare ? p.versions.find(v => v.id === p.compare.keptId) : current();
  if (!base) return bad(res, 'no current design');
  if (!p.refineRequest.trim()) return bad(res, 'describe the refinement first');
  // r4* is carried unchanged through P2: use the ratings the base version was made with
  const ratings = base.ratings?.length ? base.ratings : p.ratings;
  if (!ratings.length) return bad(res, 'this version has no rated attributes');
  const input = { brief: p.brief, ratings, baseSvg: base.svg, region: null, request: p.refineRequest };
  const job = startJob(['Refining the design', 'Checking attributes', 'Suggesting next edits'], async step => {
    const version = await runRound(input, step, { kind: 'refine', parentId: base.id });
    p.compare = { keptId: base.id, candidateId: version.id };
  });
  res.json({ jobId: job.id });
});

async function runRound(input, step, meta) {
  const p = P();
  step(0);
  const { svg, summary } = await modifyDesign(input);
  step(1);
  const checks = await checkDesign({ brief: input.brief, ratings: input.ratings, svg });
  step(2);
  const suggestions = await suggestEdits({ brief: input.brief, ratings: input.ratings, svg, checks });
  const version = {
    id: newId(), n: p.versions.length + 1, svg, summary, request: input.request,
    region: input.region, ratings: input.ratings, checks, suggestions, createdAt: Date.now(), ...meta,
  };
  p.versions.push(version);
  return version;
}

// P2 [human select]: choose which version continues (closes the loop back to the r7 state)
app.post('/api/select', (req, res) => {
  const p = P();
  const { versionId } = req.body || {};
  const v = p.versions.find(x => x.id === versionId);
  if (!v) return bad(res, 'unknown version');
  p.currentVersionId = v.id;
  p.compare = null;
  p.refineRequest = '';
  store.addToLibrary({ name: `Design v${v.n}`, svg: v.svg, origin: 'design' });
  store.save();
  res.json({ project: p, library: store.library });
});

// ------------------------------------------------------------------ P3 [human specify]: r7 -> r11
app.post('/api/spec', (req, res) => {
  const p = P();
  try { p.spec = validateSpec(req.body); } catch (e) { return bad(res, e.message); }
  p.fitLabels = [];
  store.save();
  res.json({ project: p });
});

// ------------------------------------------------------------------ P4 [model assign]: r11 + r12* -> r13*
app.post('/api/assign', (req, res) => {
  const p = P();
  if (busy) return bad(res, 'another model step is running', 409);
  if (!p.spec) return bad(res, 'write the spec first');
  if (!store.library.length) return bad(res, 'the library is empty');
  const library = store.library.slice(-24);
  const job = startJob(['Labelling library images'], async () => {
    p.fitLabels = await assignFit({ spec: p.spec, library });
  });
  res.json({ jobId: job.id });
});

// P4 [human select]: r12* -> r14_1
app.post('/api/final', (req, res) => {
  const p = P();
  const item = store.library.find(i => i.id === (req.body || {}).libraryId);
  if (!item) return bad(res, 'unknown library item');
  p.final = { libraryId: item.id, name: item.name, versions: [item.svg], verdict: null, comments: '' };
  store.save();
  res.json({ project: p });
});

// P5 [human evaluate]: r14 -> r15 ; P6 [human evaluate]: r14 -> r16
app.post('/api/final/review', (req, res) => {
  const p = P();
  if (!p.final) return bad(res, 'pick a final design first');
  const { verdict, comments } = req.body || {};
  if (verdict !== undefined) {
    if (verdict !== null && !VERDICTS.includes(verdict)) return bad(res, 'invalid verdict');
    p.final.verdict = verdict;
  }
  if (comments !== undefined) p.final.comments = String(comments).slice(0, 8000);
  store.save();
  res.json({ project: p });
});

// P7 [human modify]: r14_n -> r14_(n+1)
app.post('/api/final/edit', (req, res) => {
  const p = P();
  if (!p.final) return bad(res, 'pick a final design first');
  try {
    const svg = normalizeSvg(req.body.svg);
    p.final.versions.push(svg);
  } catch (e) { return bad(res, 'Invalid SVG: ' + e.message); }
  store.save();
  res.json({ project: p });
});
app.post('/api/final/undo', (req, res) => {
  const p = P();
  if (p.final && p.final.versions.length > 1) p.final.versions.pop();
  store.save();
  res.json({ project: p });
});

// ------------------------------------------------------------------ library management (r12*)
app.post('/api/library', (req, res) => {
  const { svg, raster, name } = req.body || {};
  try {
    const image = svg ? normalizeSvg(svg) : normalizeSvg(wrapRaster(raster.mime, raster.base64, raster.width, raster.height));
    store.addToLibrary({ name: String(name || 'upload').slice(0, 80), svg: image, origin: 'upload' });
  } catch (e) { return bad(res, 'Invalid image: ' + e.message); }
  res.json({ library: store.library });
});
app.delete('/api/library/:id', (req, res) => {
  store.db.library = store.library.filter(i => i.id !== req.params.id);
  store.save();
  res.json({ library: store.library });
});

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running on http://localhost:${port}`));
