// HTTP server: JSON API + static frontend. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { store, MEDIA_DIR } from './store.mjs';
import { demoTrainingSet } from './synthetic.mjs';
import { trainingMotionsFromCsv, annotationsFromCsv, motionFromCsv } from './csv.mjs';
import { analyzeProcess, assessProcess, createDemoPatients, createPatient, patientSummary, patientView, refineProcess, trainProcess } from './pipeline.mjs';
import { FEATURES, DIMENSIONS, DIMENSION_LABELS } from './kinematics.mjs';
import { RATING_LABELS, ML_WEIGHT } from './hybrid.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.svg': 'image/svg+xml' };
const busy = new Set();

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 200 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('request too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}
const readJson = async (req) => { const b = await readBody(req); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

function trainingSummary() {
  const t = store.getTraining();
  if (!t) return null;
  const ids = new Set(t.motions.map((m) => m.recording_id));
  return { source: t.source, recordings: ids.size, annotations: t.annotations, features: t.features || null };
}

async function exclusive(key, fn) {
  if (busy.has(key)) throw Object.assign(new Error('already running'), { status: 409 });
  busy.add(key);
  try { return await fn(); } finally { busy.delete(key); }
}

async function api(req, res, url) {
  const m = (re) => re.exec(url.pathname);
  let r;
  if (req.method === 'GET' && url.pathname === '/api/state') {
    return send(res, 200, {
      catalog: { features: FEATURES, dimensions: DIMENSIONS, dimension_labels: DIMENSION_LABELS, rating_labels: RATING_LABELS, ml_weight: ML_WEIGHT },
      training: trainingSummary(),
      model: store.getModel(),
      patients: store.listPatients().map(patientSummary),
      busy: [...busy],
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/training/demo') {
    const { motions, annotations } = demoTrainingSet();
    store.setTraining({ source: 'synthetic demo set', motions, annotations });
    return send(res, 200, { training: trainingSummary() });
  }
  if (req.method === 'POST' && url.pathname === '/api/training/upload') {
    const body = await readJson(req);
    const motions = trainingMotionsFromCsv(body.motions_csv);
    const annotations = annotationsFromCsv(body.annotations_csv);
    store.setTraining({ source: 'uploaded CSV', motions, annotations });
    return send(res, 200, { training: trainingSummary() });
  }
  if (req.method === 'POST' && url.pathname === '/api/train') {
    const out = await exclusive('train', trainProcess);
    return send(res, 200, { ...out, training: trainingSummary() });
  }
  if (req.method === 'POST' && url.pathname === '/api/patients/demo') {
    createDemoPatients();
    return send(res, 200, { patients: store.listPatients().map(patientSummary) });
  }
  if (req.method === 'POST' && url.pathname === '/api/patients') {
    const body = await readJson(req);
    const p = createPatient({ name: body.name, affected_side: body.affected_side, affected_motion: motionFromCsv(body.affected_csv), unaffected_motion: motionFromCsv(body.unaffected_csv) });
    return send(res, 200, patientView(p));
  }
  if ((r = m(/^\/api\/patients\/([\w-]+)$/)) && req.method === 'GET') {
    const p = store.getPatient(r[1]);
    return p ? send(res, 200, patientView(p)) : send(res, 404, { error: 'patient not found' });
  }
  if ((r = m(/^\/api\/patients\/([\w-]+)\/video$/)) && req.method === 'POST') {
    const p = store.getPatient(r[1]);
    if (!p) return send(res, 404, { error: 'patient not found' });
    const ext = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' }[req.headers['content-type']];
    if (!ext) return send(res, 400, { error: 'upload an mp4, webm or mov video' });
    const name = `${p.id}${ext}`;
    store.saveMedia(name, await readBody(req));
    p.video = name;
    store.savePatient(p);
    return send(res, 200, patientView(p));
  }
  if ((r = m(/^\/api\/patients\/([\w-]+)\/analyze$/)) && req.method === 'POST') {
    return send(res, 200, await exclusive(`analyze:${r[1]}`, () => analyzeProcess(r[1])));
  }
  if ((r = m(/^\/api\/patients\/([\w-]+)\/assessment$/)) && req.method === 'POST') {
    return send(res, 200, assessProcess(r[1], await readJson(req)));
  }
  if ((r = m(/^\/api\/patients\/([\w-]+)\/feedback$/)) && req.method === 'POST') {
    return send(res, 200, refineProcess(r[1], await readJson(req)));
  }
  return send(res, 404, { error: 'not found' });
}

function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/media/')) return serveFile(res, path.join(MEDIA_DIR, path.basename(url.pathname)));
    const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    return serveFile(res, file);
  } catch (e) {
    console.error(e);
    send(res, e.status || 400, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
