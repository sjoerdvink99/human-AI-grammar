import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { composeScene } from './compose.js';
import { LIBRARY_BY_ID } from '../shared/library.js';
import { AUDIO_DIR, emptyProject, getProject, listProjects, newId, saveProject } from './store.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = +process.env.PORT || 5173;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.mp4': 'audio/mp4', '.svg': 'image/svg+xml' };
const MAX_BODY = 25 * 1024 * 1024;

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const json = async (req) => JSON.parse((await readBody(req)).toString('utf8') || '{}');

/** Keep only well-formed element entries (r2*): library ids that exist, or uploads with an image data URL. */
function cleanElements(list) {
  return (Array.isArray(list) ? list : []).flatMap((e) => {
    if (e?.kind === 'library' && LIBRARY_BY_ID[e.id]) {
      const l = LIBRARY_BY_ID[e.id];
      return [{ id: l.id, kind: 'library', name: l.name, tags: l.tags }];
    }
    if (e?.kind === 'upload' && typeof e.dataUrl === 'string' && e.dataUrl.startsWith('data:image/')) {
      return [{ id: String(e.id).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || `up_${newId()}`, kind: 'upload', name: String(e.name || 'picture').slice(0, 60), tags: [], dataUrl: e.dataUrl }];
    }
    return [];
  });
}

async function serveStatic(res, rel) {
  const base = rel.startsWith('/shared/') ? ROOT : path.join(ROOT, 'public');
  const fp = path.normalize(path.join(base, rel === '/' ? 'index.html' : rel));
  if (!fp.startsWith(base)) return send(res, 403, { error: 'forbidden' });
  try {
    const data = await fs.readFile(fp);
    res.writeHead(200, { 'content-type': TYPES[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  } catch { send(res, 404, { error: 'not found' }); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = (re) => p.match(re);
  try {
    if (p === '/api/projects' && req.method === 'GET') return send(res, 200, await listProjects());
    if (p === '/api/projects' && req.method === 'POST') {
      const proj = emptyProject();
      const body = await json(req);
      if (body.page) proj.page = { ...proj.page, ...body.page };
      return send(res, 200, await saveProject(proj));
    }
    let r;
    if ((r = m(/^\/api\/projects\/([a-f0-9]{12})$/))) {
      if (req.method === 'GET') return send(res, 200, await getProject(r[1]));
      if (req.method === 'PUT') {
        const cur = await getProject(r[1]);
        const body = await json(req);
        if (body.page) cur.page = { ...cur.page, ...Object.fromEntries(Object.entries(body.page).map(([k, v]) => [k, String(v).slice(0, 4000)])) };
        if (body.elements) cur.elements = cleanElements(body.elements);
        if (Number.isInteger(body.currentScene) && body.currentScene < cur.scenes.length) cur.currentScene = body.currentScene;
        return send(res, 200, await saveProject(cur));
      }
    }
    // [model compose]~ : r1 + r2* -> r3 (each call kept as a version so rounds can be compared)
    if ((r = m(/^\/api\/projects\/([a-f0-9]{12})\/compose$/)) && req.method === 'POST') {
      const cur = await getProject(r[1]);
      const scene = await composeScene(cur.page, cur.elements);
      cur.scenes.push({ ...scene, id: newId(), createdAt: new Date().toISOString(), elementIds: cur.elements.map((e) => e.id) });
      cur.currentScene = cur.scenes.length - 1;
      return send(res, 200, await saveProject(cur));
    }
    // [human generate] : recorded narration takes -> r4*
    if ((r = m(/^\/api\/projects\/([a-f0-9]{12})\/narrations$/)) && req.method === 'POST') {
      const cur = await getProject(r[1]);
      if (cur.currentScene < 0) return send(res, 400, { error: 'Compose a scene before recording narration' });
      const buf = await readBody(req);
      if (!buf.length) return send(res, 400, { error: 'Empty recording' });
      const type = String(req.headers['content-type'] || 'audio/webm');
      const ext = type.includes('ogg') ? '.ogg' : type.includes('mp4') ? '.mp4' : '.webm';
      const id = newId();
      await fs.writeFile(path.join(AUDIO_DIR, id + ext), buf);
      cur.narrations.push({ id, file: id + ext, duration: +url.searchParams.get('duration') || null, sceneId: cur.scenes[cur.currentScene].id, createdAt: new Date().toISOString() });
      return send(res, 200, await saveProject(cur));
    }
    if ((r = m(/^\/api\/projects\/([a-f0-9]{12})\/narrations\/([a-f0-9]{12})$/)) && req.method === 'DELETE') {
      const cur = await getProject(r[1]);
      const n = cur.narrations.find((x) => x.id === r[2]);
      if (n) await fs.rm(path.join(AUDIO_DIR, n.file), { force: true });
      cur.narrations = cur.narrations.filter((x) => x.id !== r[2]);
      return send(res, 200, await saveProject(cur));
    }
    if ((r = m(/^\/audio\/([a-f0-9]{12}\.(webm|ogg|mp4))$/))) {
      const data = await fs.readFile(path.join(AUDIO_DIR, r[1]));
      res.writeHead(200, { 'content-type': TYPES['.' + r[2]] });
      return res.end(data);
    }
    if (req.method === 'GET') return serveStatic(res, p);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    send(res, e.code === 'ENOENT' ? 404 : 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
