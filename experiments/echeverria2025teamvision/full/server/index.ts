import express, { type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DEFAULT_LAYOUT, DEFAULT_STUDENTS, DEFAULT_TAG_OPTIONS } from './defaults.ts';
import {
  DATA_DIR,
  listSessions,
  loadPositions,
  loadSession,
  loadSpeech,
  loadUtterances,
  parsePositionsCsv,
  saveSession,
  sessionDir,
  sessionFile,
  updateSession,
} from './store.ts';
import { buildAnalytics } from './analytics.ts';
import { runProcessing } from './pipeline.ts';
import type { EventTag, Interval, Session, ShareState, Student, VizKey } from './types.ts';

const run = promisify(execFile);
type Req = express.Request<Record<string, string>>;
const app = express();
app.use(express.json({ limit: '2mb' }));
const upload = multer({ dest: path.join(DATA_DIR, '..', 'uploads') });
const now = () => new Date().toISOString();
const shortId = () => randomUUID().slice(0, 8);

// ---------- live updates (session changes + projector share state) ----------
const clients = new Map<string, Set<Response>>();
const shares = new Map<string, ShareState>();
function broadcast(id: string) {
  const set = clients.get(id);
  if (!set) return;
  let session: Session | null = null;
  try {
    session = loadSession(id);
  } catch {
    /* deleted */
  }
  const payload = `data: ${JSON.stringify({ session, share: shares.get(id) ?? { kind: 'none' } })}\n\n`;
  for (const r of set) r.write(payload);
}
app.get('/api/sessions/:id/events', (req: Req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  const id = req.params.id;
  if (!clients.has(id)) clients.set(id, new Set());
  clients.get(id)!.add(res);
  broadcast(id);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    clients.get(id)?.delete(res);
  });
});

function newSession(name: string, demo: boolean): Session {
  return {
    id: shortId(),
    name,
    createdAt: now(),
    demo,
    students: DEFAULT_STUDENTS,
    tagOptions: DEFAULT_TAG_OPTIONS,
    eventTags: [],
    observationNotes: [],
    layout: DEFAULT_LAYOUT,
    duration: null,
    startedAt: null,
    stoppedAt: null,
    hasVideo: false,
    hasPositions: false,
    audioStudents: [],
    processing: { vad: 'pending', asr: 'pending', coding: 'pending' },
  };
}

const wrap =
  (fn: (req: Req, res: express.Response) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      await fn(req as Req, res);
    } catch (e) {
      console.error(e);
      res.status(400).json({ error: (e as Error).message });
    }
  };

// ---------- sessions ----------
app.get('/api/sessions', wrap((_q, res) => res.json(listSessions())));
app.get('/api/sessions/:id', wrap((req, res) => res.json(loadSession(req.params.id))));
app.post(
  '/api/sessions',
  wrap((req, res) => {
    const s = newSession(String(req.body?.name || 'Simulation ' + new Date().toLocaleString()), false);
    saveSession(s);
    res.json(s);
  }),
);
app.delete(
  '/api/sessions/:id',
  wrap((req, res) => {
    fs.rmSync(sessionDir(req.params.id), { recursive: true, force: true });
    res.json({ ok: true });
  }),
);

/** Synthetic demo simulation (sensors are not available in this build). */
app.post(
  '/api/sessions/demo',
  wrap(async (req, res) => {
    const s = newSession('Demo: deteriorating patient (synthetic)', true);
    const dir = sessionDir(s.id);
    fs.mkdirSync(dir, { recursive: true });
    const args = ['scripts/demo/generate_demo.py', dir];
    if (req.body?.seedTags !== false) args.push('--seed-tags');
    await run('python3', args, { maxBuffer: 1 << 24, timeout: 600_000 });
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    s.students = meta.students;
    s.layout = meta.layout;
    s.duration = meta.duration;
    s.hasVideo = fs.existsSync(path.join(dir, 'video.mp4'));
    s.hasPositions = true;
    s.audioStudents = meta.students.map((x: Student) => x.id);
    s.startedAt = meta.startedAt ?? null;
    s.stoppedAt = meta.stoppedAt ?? null;
    s.eventTags = (meta.tags ?? []).map((t: { optionId: string; t: number }) => {
      const o = s.tagOptions.find((x) => x.id === t.optionId)!;
      return { id: shortId(), optionId: o.id, label: o.label, kind: o.kind, t: t.t, createdAt: now(), source: 'demo-seed' } satisfies EventTag;
    });
    saveSession(s);
    res.json(s);
    void runProcessing(s.id, () => broadcast(s.id));
  }),
);

// ---------- process 1/2: live tagging + notes ----------
app.post(
  '/api/sessions/:id/clock',
  wrap((req, res) => {
    const s = updateSession(req.params.id, (s) => {
      if (req.body.action === 'start') {
        s.startedAt = now();
        s.stoppedAt = null;
      } else if (req.body.action === 'stop' && s.startedAt) {
        s.stoppedAt = now();
        s.duration = s.duration ?? (Date.parse(s.stoppedAt) - Date.parse(s.startedAt)) / 1000;
      }
    });
    broadcast(s.id);
    res.json(s);
  }),
);

/** [human assign]: tag_options_1* → event_tags_1* */
app.post(
  '/api/sessions/:id/tags',
  wrap((req, res) => {
    let tag: EventTag | null = null;
    const s = updateSession(req.params.id, (s) => {
      const o = s.tagOptions.find((x) => x.id === req.body.optionId);
      if (!o) throw new Error('Unknown tag option');
      let t = typeof req.body.t === 'number' ? req.body.t : null;
      if (t === null) {
        if (!s.startedAt) throw new Error('Start the simulation clock before tagging');
        t = (Date.now() - Date.parse(s.startedAt)) / 1000;
      }
      tag = { id: shortId(), optionId: o.id, label: o.label, kind: o.kind, t: Math.round(t * 10) / 10, createdAt: now(), source: 'educator' };
      s.eventTags.push(tag);
      s.eventTags.sort((a, b) => a.t - b.t);
    });
    broadcast(s.id);
    res.json(tag);
  }),
);
app.delete(
  '/api/sessions/:id/tags/:tagId',
  wrap((req, res) => {
    const s = updateSession(req.params.id, (s) => {
      s.eventTags = s.eventTags.filter((t) => t.id !== req.params.tagId);
      s.observationNotes = s.observationNotes.filter((n) => n.tagId !== req.params.tagId);
    });
    broadcast(s.id);
    res.json({ ok: true });
  }),
);

/** [human specify]: event_tags_1* → + observation_notes_1* */
app.post(
  '/api/sessions/:id/notes',
  wrap((req, res) => {
    const text = String(req.body.text ?? '').trim();
    if (!text) throw new Error('Note is empty');
    const s = updateSession(req.params.id, (s) => {
      if (!s.eventTags.some((t) => t.id === req.body.tagId)) throw new Error('Unknown tag');
      s.observationNotes.push({ id: shortId(), tagId: req.body.tagId, text, createdAt: now() });
    });
    broadcast(s.id);
    res.json(s);
  }),
);
app.delete(
  '/api/sessions/:id/notes/:noteId',
  wrap((req, res) => {
    const s = updateSession(req.params.id, (s) => {
      s.observationNotes = s.observationNotes.filter((n) => n.id !== req.params.noteId);
    });
    broadcast(s.id);
    res.json(s);
  }),
);

// ---------- sensor data upload (real sessions) ----------
const PALETTE = ['#d9480f', '#1971c2', '#2f9e44', '#9c36b5', '#e67700', '#0c8599', '#c2255c', '#5c940d'];
app.post(
  '/api/sessions/:id/upload',
  upload.fields([{ name: 'positions', maxCount: 1 }, { name: 'video', maxCount: 1 }, { name: 'layout', maxCount: 1 }, { name: 'audio', maxCount: 16 }]),
  wrap((req, res) => {
    const id = req.params.id;
    const files = req.files as Record<string, Express.Multer.File[]>;
    fs.mkdirSync(sessionFile(id, 'audio'), { recursive: true });
    const s = updateSession(id, (s) => {
      if (files.positions?.[0]) {
        const rows = parsePositionsCsv(fs.readFileSync(files.positions[0].path, 'utf8'));
        fs.renameSync(files.positions[0].path, sessionFile(id, 'positions.csv'));
        const ids = [...new Set(rows.map((r) => r.student))];
        s.students = ids.map((sid, i) => s.students.find((x) => x.id === sid) ?? { id: sid, name: sid, role: 'Student', color: PALETTE[i % PALETTE.length] });
        s.duration = Math.max(s.duration ?? 0, ...rows.map((r) => r.t));
        s.hasPositions = true;
      }
      for (const f of files.audio ?? []) {
        const sid = path.basename(f.originalname).replace(/\.wav$/i, '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
        fs.renameSync(f.path, sessionFile(id, `audio/${sid}.wav`));
        if (!s.audioStudents.includes(sid)) s.audioStudents.push(sid);
      }
      if (files.video?.[0]) {
        fs.renameSync(files.video[0].path, sessionFile(id, 'video.mp4'));
        s.hasVideo = true;
      }
      if (files.layout?.[0]) s.layout = JSON.parse(fs.readFileSync(files.layout[0].path, 'utf8'));
      s.processing = { vad: 'pending', asr: 'pending', coding: 'pending' };
    });
    broadcast(id);
    res.json(s);
  }),
);

app.post(
  '/api/sessions/:id/process',
  wrap((req, res) => {
    const id = req.params.id;
    void runProcessing(id, () => broadcast(id));
    res.json({ ok: true });
  }),
);

// ---------- process 8: [tool_2 select] analytics for an interval ----------
app.get(
  '/api/sessions/:id/analytics',
  wrap((req, res) => {
    const id = req.params.id;
    const s = loadSession(id);
    const duration = s.duration ?? 0;
    const q = req.query as Record<string, string>;
    const interval: Interval = {
      kind: (q.kind as Interval['kind']) ?? 'whole',
      start: q.start !== undefined ? Math.max(0, +q.start) : 0,
      end: q.end !== undefined ? Math.min(duration, +q.end) : duration,
      label: q.label ?? 'Whole simulation',
      tagId: q.tagId,
    };
    if (!(interval.end > interval.start)) throw new Error('Empty interval');
    res.json(
      buildAnalytics(
        { students: s.students, layout: s.layout, positions: loadPositions(id), speech: loadSpeech(id), utterances: loadUtterances(id), duration, hasVideo: s.hasVideo },
        interval,
      ),
    );
  }),
);

app.get('/api/sessions/:id/speech', wrap((req, res) => res.json(loadSpeech(req.params.id))));

// ---------- processes 9/10/11: [tool_2 execute] share to projector ----------
app.get('/api/sessions/:id/share', (req: Req, res) => res.json(shares.get(req.params.id) ?? { kind: 'none' }));
app.post(
  '/api/sessions/:id/share',
  wrap((req, res) => {
    const b = req.body as ShareState;
    let st: ShareState;
    if (b.kind === 'visualisations') {
      const allowed: VizKey[] = ['priority_chart', 'ward_map', 'sociogram', 'communication_network'];
      const viz = [...new Set(b.viz)].filter((v) => allowed.includes(v));
      if (viz.length < 1 || viz.length > 3) throw new Error('Choose one to three visualisations');
      st = { kind: 'visualisations', scope: b.scope, interval: b.interval, viz, at: now() };
    } else if (b.kind === 'video') {
      if (!loadSession(req.params.id).hasVideo) throw new Error('No video for this session');
      st = { kind: 'video', interval: b.interval, excerpt: b.excerpt, at: now() };
    } else st = { kind: 'none' };
    shares.set(req.params.id, st);
    broadcast(req.params.id);
    res.json(st);
  }),
);

// ---------- files (video supports HTTP range via express.static) ----------
app.use('/files', express.static(DATA_DIR, { index: false, dotfiles: 'deny' }));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_q, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X debrief server on http://localhost:${port}`));
