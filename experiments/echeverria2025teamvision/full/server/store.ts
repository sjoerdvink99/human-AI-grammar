import fs from 'node:fs';
import path from 'node:path';
import type { PositionRow, Session, SpeechSegment, Utterance } from './types.ts';

export const DATA_DIR = path.resolve(process.env.DEBRIEF_DATA ?? 'data/sessions');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const sessionDir = (id: string) => {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('bad session id');
  return path.join(DATA_DIR, id);
};
export const sessionFile = (id: string, name: string) => path.join(sessionDir(id), name);

export function listSessions(): Session[] {
  return fs
    .readdirSync(DATA_DIR)
    .filter((d) => fs.existsSync(path.join(DATA_DIR, d, 'session.json')))
    .map((d) => loadSession(d))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function loadSession(id: string): Session {
  return JSON.parse(fs.readFileSync(sessionFile(id, 'session.json'), 'utf8'));
}

export function saveSession(s: Session): void {
  fs.mkdirSync(sessionDir(s.id), { recursive: true });
  const f = sessionFile(s.id, 'session.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(s, null, 2));
  fs.renameSync(f + '.tmp', f);
}

export function updateSession(id: string, fn: (s: Session) => void): Session {
  const s = loadSession(id);
  fn(s);
  saveSession(s);
  return s;
}

function readJson<T>(id: string, name: string, fallback: T): T {
  const f = sessionFile(id, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback;
}
export const writeJson = (id: string, name: string, v: unknown) => fs.writeFileSync(sessionFile(id, name), JSON.stringify(v));

export const loadSpeech = (id: string) => readJson<SpeechSegment[]>(id, 'speech_activity.json', []);
export const loadUtterances = (id: string) => readJson<Utterance[]>(id, 'transcripts.json', []);

/** position_data CSV: header t,student,x,y,orientation */
export function parsePositionsCsv(text: string): PositionRow[] {
  const lines = text.trim().split(/\r?\n/);
  const header = lines.shift()!.split(',').map((h) => h.trim().toLowerCase());
  const idx = (n: string) => {
    const i = header.indexOf(n);
    if (i < 0) throw new Error(`positions CSV is missing column "${n}"`);
    return i;
  };
  const [it, is, ix, iy, io] = ['t', 'student', 'x', 'y', 'orientation'].map(idx);
  return lines.filter(Boolean).map((l) => {
    const c = l.split(',');
    return { t: +c[it], student: c[is].trim(), x: +c[ix], y: +c[iy], orientation: +c[io] };
  });
}

const positionCache = new Map<string, { mtime: number; rows: PositionRow[] }>();
export function loadPositions(id: string): PositionRow[] {
  const f = sessionFile(id, 'positions.csv');
  if (!fs.existsSync(f)) return [];
  const mtime = fs.statSync(f).mtimeMs;
  const c = positionCache.get(id);
  if (c && c.mtime === mtime) return c.rows;
  const rows = parsePositionsCsv(fs.readFileSync(f, 'utf8'));
  positionCache.set(id, { mtime, rows });
  return rows;
}
