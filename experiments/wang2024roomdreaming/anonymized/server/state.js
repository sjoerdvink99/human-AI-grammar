// Session state: one object per working session, named after the design identifiers.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const SESSION_DIR = path.join(DATA_DIR, 'sessions');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(SESSION_DIR, { recursive: true });

const sessions = new Map();

/**
 * @typedef {object} Session
 * @property {string} id
 * @property {{path:string,url:string,width:number,height:number}} referenceImage  r1
 * @property {Array} layout        r2
 * @property {Array} regions       r3
 * @property {string} brief        r4 (current version)
 * @property {object} settings     r5 (current version)
 * @property {string[]} keywords   r6 (current version)
 * @property {Array} rounds        one entry per pass through process 2 / the loop in process 3,
 *                                 each with brief, settings, keywords, expansions (r7), prompts (r8), images (r9)
 * @property {object|null} selection r10
 * @property {{stage:string,error?:string}} status
 */
export function createSession(referenceImage) {
  const s = {
    id: crypto.randomUUID(),
    referenceImage,
    layout: null,
    regions: null,
    brief: '',
    settings: null,
    keywords: [],
    rounds: [],
    selection: null,
    status: { stage: 'idle' },
  };
  sessions.set(s.id, s);
  save(s);
  return s;
}

export function getSession(id) {
  if (sessions.has(id)) return sessions.get(id);
  const file = path.join(SESSION_DIR, `${path.basename(id)}.json`);
  if (fs.existsSync(file)) {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (s.status?.stage && !['idle', 'ready', 'error'].includes(s.status.stage)) s.status = { stage: 'ready' };
    sessions.set(id, s);
    return s;
  }
  return null;
}

export function save(s) {
  fs.writeFileSync(path.join(SESSION_DIR, `${s.id}.json`), JSON.stringify(s));
}

/** Public view without server paths. */
export function publicSession(s) {
  const { path: _p, ...ref } = s.referenceImage;
  return { ...s, referenceImage: ref };
}
