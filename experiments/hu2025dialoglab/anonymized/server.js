// HTTP server: static UI + JSON API. Zero dependencies.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraryAssets, assetSvg } from './lib/assets.js';
import { composePackage, composeScenePrompts, validatePackage } from './lib/compose.js';
import { startSession, appendLine, selectOutcome, applyOutcome, composeDialogueTurn, sceneOf } from './lib/engine.js';
import { narrationPrompt, optionsPrompt, validateOptions, replyPrompt, interactionPrompt, analysisPrompt, SYSTEM_STORY } from './lib/prompts.js';
import { extractLabels, evaluateLabels, translateChart } from './lib/analysis.js';
import { executePlaytest, evaluatePackage, translateGraph } from './lib/playtest.js';
import { callModel } from './lib/model.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(DATA, file), 'utf8')); } catch { return fallback; }
}
async function writeJson(file, value) {
  const full = path.join(DATA, file);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, JSON.stringify(value, null, 2));
}

const getProject = () => readJson('project.json', null);
const getPackage = () => readJson('package.json', null);
const getUploads = () => readJson('uploads.json', []);
const getSession = (id) => readJson(`sessions/${path.basename(id)}.json`, null);
const saveSession = (s) => writeJson(`sessions/${s.id}.json`, s);

async function listSessions() {
  try {
    const files = (await fs.readdir(path.join(DATA, 'sessions'))).filter((f) => f.endsWith('.json'));
    const all = await Promise.all(files.map((f) => readJson(`sessions/${f}`, null)));
    return all.filter(Boolean).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  } catch { return []; }
}

async function assetIndex() {
  const lib = libraryAssets();
  const idx = {};
  for (const a of [...lib.r1, ...lib.r2, ...(await getUploads())]) idx[a.id] = a.src;
  return idx;
}

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const must = (v, msg, status = 400) => { if (!v) throw new HttpError(status, msg); return v; };

async function loadPlay(id) {
  const session = must(await getSession(id), 'session not found', 404);
  const pkg = must(await getPackage(), 'no compiled game', 404);
  return { session, pkg };
}

const routes = {
  // ---- Process 1 ----
  'GET /api/library': async () => ({ ...libraryAssets(), uploads: await getUploads() }),
  'POST /api/upload': async (b) => {
    const m = /^data:(image\/(png|jpeg|webp|gif|svg\+xml));base64,(.+)$/.exec(b.dataUrl || '');
    must(m, 'expected an image data URL');
    must(['background', 'sprite'].includes(b.kind), 'kind must be background or sprite');
    const ext = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif', 'svg+xml': 'svg' }[m[2]];
    const id = `up-${Date.now().toString(36)}`;
    await fs.mkdir(path.join(DATA, 'uploads'), { recursive: true });
    await fs.writeFile(path.join(DATA, 'uploads', `${id}.${ext}`), Buffer.from(m[3], 'base64'));
    const asset = { id, kind: b.kind, name: String(b.name || id).slice(0, 60), src: `/uploads/${id}.${ext}` };
    await writeJson('uploads.json', [...(await getUploads()), asset]);
    return asset;
  },
  'GET /api/project': async () => (await getProject()) || {},
  'PUT /api/project': async (b) => { await writeJson('project.json', b); return { ok: true }; },
  // tool_1 compose -> r11*
  'POST /api/compose/prompts': async (b) => composeScenePrompts(b.project || {}),
  // tool_1 compose -> r12
  'POST /api/compile': async (b) => {
    const project = must(b.project, 'project required');
    must(project.r8?.length, 'save at least one scene before compiling');
    await writeJson('project.json', project);
    const pkg = composePackage(project, await assetIndex());
    await writeJson('package.json', pkg);
    return pkg;
  },
  'GET /api/package': async () => (await getPackage()) || null,

  // ---- Process 2: execute + narrate ----
  'POST /api/play/start': async () => {
    const pkg = must(await getPackage(), 'compile a game first');
    const session = startSession(pkg);
    await saveSession(session);
    return { session };
  },
  'GET /api/play/session': async (_b, q) => ({ session: must(await getSession(q.get('id') || ''), 'session not found', 404) }),
  'POST /api/play/narrate': async (b) => {
    const { session, pkg } = await loadPlay(b.sessionId);
    const r14 = narrationPrompt(pkg, session);
    const r15 = await callModel(r14, { system: SYSTEM_STORY });
    must(r15, 'empty narration', 502);
    if (b.replaceLineId) session.transcript = session.transcript.filter((l) => l.id !== b.replaceLineId);
    const line = appendLine(session, { speaker: 'Narrator', kind: 'narration', text: r15 });
    session.needsNarration = false;
    await saveSession(session);
    return { session, line, prompt: r14 };
  },

  // ---- Process 3: player writes ----
  'POST /api/play/write': async (b) => {
    const { session } = await loadPlay(b.sessionId);
    const r17 = String(b.text || '').trim();
    must(r17, 'write something first');
    appendLine(session, { speaker: 'Player', kind: 'player', text: r17.slice(0, 1000) });
    await saveSession(session);
    return { session };
  },

  // ---- Process 4: talk ----
  'POST /api/play/talk/options': async (b) => {
    const { session, pkg } = await loadPlay(b.sessionId);
    const scene = sceneOf(pkg, session.sceneId);
    const character = must(scene.characters.find((c) => c.id === b.characterId), 'that character is not here'); // r18
    const r19 = optionsPrompt(pkg, session, character);
    const r20 = await callModel(r19, { system: SYSTEM_STORY, json: true, validate: validateOptions });
    return { options: r20, prompt: r19, characterId: character.id };
  },
  'POST /api/play/talk/say': async (b) => {
    const { session, pkg } = await loadPlay(b.sessionId);
    const scene = sceneOf(pkg, session.sceneId);
    const character = must(scene.characters.find((c) => c.id === b.characterId), 'that character is not here');
    const r21 = must(String(b.line || '').trim(), 'choose a line');
    const r22 = composeDialogueTurn(session, character, r21);
    const r23 = replyPrompt(pkg, session, character, r22);
    const r24 = await callModel(r23, { system: SYSTEM_STORY });
    must(r24, 'empty reply', 502);
    r22.history.push({ speaker: character.name, text: r24 });
    appendLine(session, { speaker: 'Player', kind: 'dialogue', text: r21, meta: { to: character.name } });
    appendLine(session, { speaker: character.name, kind: 'dialogue', text: r24 });
    await saveSession(session);
    return { session, prompt: r23 };
  },

  // ---- Process 5: interact ----
  'POST /api/play/interact': async (b) => {
    const { session, pkg } = await loadPlay(b.sessionId);
    must(!session.ended, 'the story has ended');
    const r25 = { objectId: b.objectId, verb: b.verb, exitTo: b.exitTo };
    const r26 = selectOutcome(pkg, session, r25);
    const r27 = interactionPrompt(pkg, session, r25, r26);
    const r28 = await callModel(r27, { system: SYSTEM_STORY });
    const label = r25.exitTo ? `go: ${r26.reason}` : `${r25.verb} ${r26.object?.name || ''}`.trim();
    appendLine(session, { speaker: 'Player', kind: 'action', text: label, meta: { outcome: r26.outcome } });
    appendLine(session, { speaker: 'Narrator', kind: 'narration', text: r28, meta: { outcome: r26.outcome } });
    const effect = applyOutcome(session, pkg, r26);
    await saveSession(session);
    return { session, outcome: r26.outcome, moved: effect.moved, prompt: r27 };
  },

  // ---- Process 6/7: review ----
  'GET /api/sessions': async () => listSessions(),
  'POST /api/review/analyze': async (b) => {
    const r30 = await resolvePassages(b.passages);
    const r31 = extractLabels(r30);
    const pkg = await getPackage();
    const names = Object.fromEntries((pkg?.scenes || []).map((s) => [s.id, s.title]));
    const r32 = evaluateLabels(r31, names);
    const r33 = translateChart(r32);
    return { labels: r31, stats: r32, chart: r33 };
  },
  'POST /api/review/ask': async (b) => {
    const r30 = await resolvePassages(b.passages);
    const r32 = must(b.stats, 'analyze the selection first');
    const r34 = must(String(b.question || '').trim(), 'ask a question');
    const r35 = await callModel(analysisPrompt(r30, r32, r34));
    return { answer: r35 };
  },

  // ---- Process 8: test + modify ----
  'POST /api/test': async () => {
    const pkg = must(await getPackage(), 'compile a game first');
    const run = executePlaytest(pkg); // r36
    const r37 = evaluatePackage(pkg, run);
    const r38 = translateGraph(pkg, r37);
    return { trace: run.trace, evaluation: r37, graph: r38 };
  },
  'PUT /api/package': async (b) => {
    const errors = validatePackage(b.package);
    if (errors.length) throw new HttpError(422, errors.join('\n'));
    await writeJson('package.json', b.package);
    return { ok: true };
  },
};

async function resolvePassages(refs) {
  must(Array.isArray(refs) && refs.length, 'select at least one passage');
  const cache = {};
  const out = [];
  for (const r of refs) {
    cache[r.sessionId] ??= await getSession(r.sessionId);
    const s = cache[r.sessionId];
    const line = s?.transcript.find((l) => l.id === r.lineId);
    if (line) out.push({ ...line, sessionId: s.id, sessionTitle: `${s.title} · ${s.startedAt.slice(0, 16).replace('T', ' ')}` });
  }
  must(out.length, 'selected passages were not found');
  return out;
}

async function serveStatic(res, file) {
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const key = `${req.method} ${url.pathname}`;
    try {
      if (routes[key]) {
        const b = req.method === 'GET' ? {} : await body(req);
        return send(res, 200, await routes[key](b, url.searchParams));
      }
      if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'no such route' });
      if (url.pathname.startsWith('/assets/')) {
        const svg = assetSvg(path.basename(url.pathname, '.svg'));
        if (!svg) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        return res.end(svg);
      }
      if (url.pathname.startsWith('/uploads/')) return serveStatic(res, path.join(DATA, 'uploads', path.basename(url.pathname)));
      const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, '');
      if (rel.includes('..')) { res.writeHead(400); return res.end(); }
      return serveStatic(res, path.join(PUBLIC, rel));
    } catch (e) {
      send(res, e.status || 500, { error: e.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
