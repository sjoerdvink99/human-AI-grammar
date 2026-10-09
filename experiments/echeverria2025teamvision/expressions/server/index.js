import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  emptySession, listSessions, loadSession, saveSession, updateSession, sessionDir, newId,
} from './store.js';
import { runP3, runP4, runP5, runP6, runP7, runTools, selectInterval, SPEECH_CODE_SCHEME, VISUAL_IDS } from './pipeline.js';
import { parsePositionCsv } from './tools/analytics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const jsonParser = express.json({ limit: '5mb' });
app.use((req, res, next) => (req.path.includes('/upload/') ? next() : jsonParser(req, res, next)));
app.use(express.static(path.join(__dirname, '..', 'public')));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  const code = e.code === 'ENOENT' ? 404 : e.status || 400;
  res.status(code).json({ error: e.message });
});
const nowClock = (s) => s.clock.offset + (s.clock.startedAt ? (Date.now() - s.clock.startedAt) / 1000 : 0);

app.get('/api/config', (req, res) => res.json({ speechCodeScheme: SPEECH_CODE_SCHEME, visualIds: VISUAL_IDS }));

app.get('/api/sessions', wrap(async (req, res) => res.json(await listSessions())));
app.post('/api/sessions', wrap(async (req, res) => {
  const s = emptySession(req.body?.name);
  await saveSession(s);
  res.json(s);
}));
app.get('/api/sessions/:id', wrap(async (req, res) => {
  const s = await loadSession(req.params.id);
  res.json({ ...s, clockNow: nowClock(s) });
}));
app.patch('/api/sessions/:id', wrap(async (req, res) => {
  const b = req.body || {};
  const s = await updateSession(req.params.id, (s) => {
    if (typeof b.name === 'string') s.name = b.name.slice(0, 200);
    if (b.layout) {
      const l = b.layout;
      if (!(l.width > 0 && l.height > 0) || !Array.isArray(l.zones)) throw new Error('layout needs width, height (m) and zones[]');
      s.layout = { width: +l.width, height: +l.height, zones: l.zones.map((z, i) => ({ id: String(z.id || `z${i + 1}`), name: String(z.name || `Zone ${i + 1}`), x: +z.x, y: +z.y, w: +z.w, h: +z.h, priority: !!z.priority })) };
    }
    if (b.videoOffset !== undefined) s.videoOffset = +b.videoOffset || 0;
    if (Array.isArray(b.tagOptions)) s.tagOptions = [...new Set(b.tagOptions.map((t) => String(t).trim()).filter(Boolean))];
  });
  res.json(s);
}));

// ---- session clock (timestamps for P1/P2) ----
app.post('/api/sessions/:id/clock', wrap(async (req, res) => {
  const { action, t } = req.body || {};
  const s = await updateSession(req.params.id, (s) => {
    const cur = nowClock(s);
    if (action === 'start' && !s.clock.startedAt) s.clock.startedAt = Date.now();
    else if (action === 'pause') s.clock = { startedAt: null, offset: cur };
    else if (action === 'reset') s.clock = { startedAt: null, offset: 0 };
    else if (action === 'set') s.clock = { startedAt: s.clock.startedAt ? Date.now() : null, offset: Math.max(0, +t || 0) };
    s.duration = Math.max(s.duration || 0, nowClock(s));
  });
  res.json({ clock: s.clock, clockNow: nowClock(s) });
}));

// ---- P1: [human assign] tag_options_1* -> event_tags_1* ----
app.post('/api/sessions/:id/tags', wrap(async (req, res) => {
  const { tag, t } = req.body || {};
  const tag2 = await updateSession(req.params.id, (s) => {
    if (!s.tagOptions.includes(tag)) throw new Error(`"${tag}" is not one of the tag options`);
    const time = t === undefined || t === null ? nowClock(s) : +t;
    const et = { id: newId(), t: Math.round(time * 10) / 10, tag, author: 'teacher', createdAt: new Date().toISOString() };
    s.eventTags.push(et);
    s.eventTags.sort((a, b) => a.t - b.t);
    s.duration = Math.max(s.duration || 0, et.t);
    return et;
  });
  res.json(tag2);
}));
app.delete('/api/sessions/:id/tags/:tagId', wrap(async (req, res) => {
  await updateSession(req.params.id, (s) => {
    s.eventTags = s.eventTags.filter((t) => t.id !== req.params.tagId);
    s.observationNotes = s.observationNotes.map((n) => (n.tagId === req.params.tagId ? { ...n, tagId: null } : n));
  });
  res.json({ ok: true });
}));

// ---- P2: [human specify] event_tags_1* -> event_tags_1* + observation_notes_1* ----
app.post('/api/sessions/:id/notes', wrap(async (req, res) => {
  const { text, tagId, t } = req.body || {};
  if (!text || !String(text).trim()) throw new Error('Note text is empty');
  const note = await updateSession(req.params.id, (s) => {
    const tag = tagId ? s.eventTags.find((x) => x.id === tagId) : null;
    if (tagId && !tag) throw new Error('Tag not found');
    const time = tag ? tag.t : t === undefined || t === null ? nowClock(s) : +t;
    const n = { id: newId(), t: Math.round(time * 10) / 10, tagId: tag ? tag.id : null, text: String(text).trim().slice(0, 4000), createdAt: new Date().toISOString() };
    s.observationNotes.push(n);
    s.observationNotes.sort((a, b) => a.t - b.t);
    return n;
  });
  res.json(note);
}));
app.delete('/api/sessions/:id/notes/:noteId', wrap(async (req, res) => {
  await updateSession(req.params.id, (s) => { s.observationNotes = s.observationNotes.filter((n) => n.id !== req.params.noteId); });
  res.json({ ok: true });
}));

// ---- uploads (raw body) ----
const raw = express.raw({ type: () => true, limit: '2gb' });
app.post('/api/sessions/:id/upload/:kind', raw, wrap(async (req, res) => {
  const { id, kind } = req.params;
  const filename = String(req.query.filename || 'file');
  const ext = path.extname(filename).toLowerCase();
  const dir = sessionDir(id);
  await loadSession(id);
  let rel;
  if (kind === 'positions') {
    parsePositionCsv(req.body.toString('utf8')); // validate
    rel = 'positions.csv';
  } else if (kind === 'layout') {
    if (!['.svg', '.png', '.jpg', '.jpeg'].includes(ext)) throw new Error('Layout must be SVG, PNG or JPG');
    rel = `ward_layout${ext}`;
  } else if (kind === 'layout-json') {
    const l = JSON.parse(req.body.toString('utf8'));
    await updateSession(id, (s) => { s.layout = l; });
    return res.json({ ok: true });
  } else if (kind === 'video') {
    rel = `video${ext || '.mp4'}`;
  } else if (kind === 'audio' || kind === 'transcript') {
    const nurse = String(req.query.nurse || path.basename(filename, ext)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);
    if (!nurse) throw new Error('Nurse id required');
    if (kind === 'audio' && ext !== '.wav') throw new Error('Audio must be a WAV file');
    rel = path.join('audio', `${nurse}${kind === 'audio' ? '.wav' : '.json'}`);
    await fs.mkdir(path.join(dir, 'audio'), { recursive: true });
    await fs.writeFile(path.join(dir, rel), req.body);
    if (kind === 'audio') {
      await updateSession(id, (s) => {
        s.files.audio = s.files.audio.filter((a) => a.nurse !== nurse).concat({ nurse, file: rel });
        s.files.audio.sort((a, b) => a.nurse.localeCompare(b.nurse));
      });
    }
    return res.json({ ok: true, nurse });
  } else throw new Error(`Unknown upload kind ${kind}`);
  await fs.writeFile(path.join(dir, rel), req.body);
  await updateSession(id, (s) => {
    if (kind === 'positions') s.files.positions = rel;
    if (kind === 'layout') s.files.layoutImage = rel;
    if (kind === 'video') s.files.video = rel;
  });
  res.json({ ok: true });
}));

app.get('/api/sessions/:id/files/:kind', wrap(async (req, res) => {
  const s = await loadSession(req.params.id);
  const rel = { video: s.files.video, layout: s.files.layoutImage, positions: s.files.positions }[req.params.kind];
  if (!rel) return res.status(404).json({ error: 'not uploaded' });
  res.sendFile(path.join(sessionDir(s.id), rel), { root: '/' });
}));
app.get('/api/sessions/:id/audio/:nurse', wrap(async (req, res) => {
  const s = await loadSession(req.params.id);
  const a = s.files.audio.find((x) => x.nurse === req.params.nurse);
  if (!a) return res.status(404).json({ error: 'no such stream' });
  res.sendFile(path.join(sessionDir(s.id), a.file), { root: '/' });
}));

// ---- processes 3–7 (run in background; poll session.status) ----
const RUNNERS = { p3: runP3, p4: runP4, p5: runP5, p6: runP6, p7: runP7, tools: runTools };
app.post('/api/sessions/:id/run/:p', wrap(async (req, res) => {
  const fn = RUNNERS[req.params.p];
  if (!fn) throw new Error('Unknown process');
  await loadSession(req.params.id);
  fn(req.params.id).catch((e) => console.error(`[${req.params.p}]`, e.message));
  res.status(202).json({ started: req.params.p });
}));

// ---- P8: [human select] interval_1 -> [tool_2 select] ----
app.post('/api/sessions/:id/interval', wrap(async (req, res) => {
  res.json(await selectInterval(req.params.id, req.body || {}));
}));
app.delete('/api/sessions/:id/interval', wrap(async (req, res) => {
  await updateSession(req.params.id, (s) => { s.derived.visuals.v2 = null; s.derived.videoExcerpt = null; });
  res.json({ ok: true });
}));

// ---- P9 / P10 / P11: [tool_2 execute] projection ----
let projector = { kind: 'idle', at: Date.now() };
const listeners = new Set();
const TITLES = { priority_chart: 'Priority behaviours', ward_map: 'Ward map', sociogram: 'Sociogram', communication_network: 'Communication network' };

app.post('/api/projector', wrap(async (req, res) => {
  const { sessionId, kind, items } = req.body || {};
  if (kind === 'clear') projector = { kind: 'idle', at: Date.now() };
  else {
    const s = await loadSession(sessionId);
    if (kind === 'overview' || kind === 'filtered') {
      const v = kind === 'overview' ? s.derived.visuals.v1 : s.derived.visuals.v2;
      if (!v) throw new Error('No filtered visualisations yet — select an interval first');
      const chosen = (items || []).filter((i) => VISUAL_IDS.includes(i) && v[i]);
      if (!chosen.length) throw new Error('Select at least one available visualisation');
      projector = { kind, sessionId, sessionName: s.name, interval: kind === 'filtered' ? v.interval : null, items: chosen.map((i) => ({ id: i, title: TITLES[i], svg: v[i] })), at: Date.now() };
    } else if (kind === 'video') {
      if (!s.derived.videoExcerpt) throw new Error('No video excerpt — upload a video and select an interval');
      projector = { kind, sessionId, sessionName: s.name, interval: s.derived.visuals.v2?.interval, video: s.derived.videoExcerpt, at: Date.now() };
    } else throw new Error('Unknown projection kind');
  }
  for (const l of listeners) l.write(`data: ${JSON.stringify(projector)}\n\n`);
  res.json({ ok: true, kind: projector.kind, items: projector.items?.map((i) => i.id) });
}));
app.get('/api/projector', (req, res) => res.json(projector));
app.get('/api/projector/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify(projector)}\n\n`);
  listeners.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); listeners.delete(res); });
});

const PORT = +(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`Simulation debrief running at http://localhost:${PORT}  (projector: /projector.html)`));
