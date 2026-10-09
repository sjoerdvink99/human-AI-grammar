// File-backed session store: data/sessions/<id>/session.json plus uploaded files.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const SESS_DIR = path.join(DATA_DIR, 'sessions');

/** tag_options_1 default set (categorical). Teachers can add custom options per session. */
export const DEFAULT_TAG_OPTIONS = [
  'Handover',
  'Patient deteriorates',
  'Call for help / MET',
  'Task allocation',
  'Medication',
  'Communication breakdown',
  'Good teamwork',
  'Safety issue',
];

export const DEFAULT_LAYOUT = {
  width: 16,
  height: 10,
  zones: [],
};

export const newId = () => crypto.randomBytes(6).toString('hex');
export const sessionDir = (id) => path.join(SESS_DIR, id.replace(/[^a-z0-9_-]/gi, ''));

export function emptySession(name) {
  return {
    id: newId(),
    name: name || 'Untitled simulation',
    createdAt: new Date().toISOString(),
    duration: 0,
    clock: { startedAt: null, offset: 0 },
    tagOptions: [...DEFAULT_TAG_OPTIONS],
    eventTags: [],
    observationNotes: [],
    layout: structuredClone(DEFAULT_LAYOUT),
    videoOffset: 0,
    files: { positions: null, layoutImage: null, video: null, audio: [] },
    derived: {
      speechActivity: null,
      priorityBehaviours: null,
      speakingInteractions: null,
      transcripts: null,
      speechCodes: null,
      codeCooccurrences: null,
      visuals: { v1: {}, v2: null },
      videoExcerpt: null,
    },
    status: {},
  };
}

export async function listSessions() {
  await fs.mkdir(SESS_DIR, { recursive: true });
  const out = [];
  for (const d of await fs.readdir(SESS_DIR)) {
    try {
      const s = JSON.parse(await fs.readFile(path.join(SESS_DIR, d, 'session.json'), 'utf8'));
      out.push({ id: s.id, name: s.name, createdAt: s.createdAt });
    } catch { /* skip */ }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function loadSession(id) {
  const s = JSON.parse(await fs.readFile(path.join(sessionDir(id), 'session.json'), 'utf8'));
  return s;
}

// serialize writes per session
const locks = new Map();
export async function saveSession(s) {
  const prev = locks.get(s.id) || Promise.resolve();
  const next = prev.then(async () => {
    await fs.mkdir(sessionDir(s.id), { recursive: true });
    const tmp = path.join(sessionDir(s.id), `session.json.${process.pid}.tmp`);
    await fs.writeFile(tmp, JSON.stringify(s, null, 1));
    await fs.rename(tmp, path.join(sessionDir(s.id), 'session.json'));
  });
  locks.set(s.id, next.catch(() => {}));
  return next;
}

/** Load, mutate, save — serialized per session to avoid lost updates. */
const mutexes = new Map();
export function updateSession(id, fn) {
  const prev = mutexes.get(id) || Promise.resolve();
  const run = prev.then(async () => {
    const s = await loadSession(id);
    const r = await fn(s);
    await saveSession(s);
    return r === undefined ? s : r;
  });
  mutexes.set(id, run.catch(() => {}));
  return run;
}
