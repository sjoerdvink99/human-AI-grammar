// Session persistence: one JSON file per therapy session.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const DIRS = {
  sessions: path.join(DATA_DIR, 'sessions'),
  images: path.join(DATA_DIR, 'images'),
  audio: path.join(DATA_DIR, 'audio'),
  books: path.join(DATA_DIR, 'books'),
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

export const newId = () => crypto.randomBytes(6).toString('hex');
const isId = (id) => /^[a-f0-9]{12}$/.test(id);
const file = (id) => path.join(DIRS.sessions, `${id}.json`);

/** Empty session: every representation from the design, named after its id without version. */
export function emptySession(clientName = '') {
  return {
    id: newId(),
    clientName,
    createdAt: new Date().toISOString(),
    // process 1
    nightmare_text: '',
    dream_scene: '',
    dream_elements: [],
    selected_elements: [],
    initial_emotions: [],
    associations: '',
    waking_triggers: '',
    // process 2
    positive_suggestions: [],
    selected_changes: [],
    reprocess_instruction: '',
    reprocessed_ending: '',
    image_prompt: [], // versions: {version, text, feedback}
    dream_images: [], // rounds: {round, promptVersion, feedback, images:[{file, caption, status, error}]}
    // process 4
    chosen_dream_image: null, // {round, index}
    meditation_text: '',
    text_review: null, // {approved, comment}
    spoken_meditation: null, // {file, mime}
    review_emotions: [],
    // process 5
    scene_segments: [],
    book_image_prompts: [],
    book_images: [],
    picture_book: null, // {file, createdAt}
    book_status: 'idle', // idle | running | done | error
    book_error: '',
  };
}

export function list() {
  return fs.readdirSync(DIRS.sessions)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIRS.sessions, f), 'utf8')))
    .map((s) => ({ id: s.id, clientName: s.clientName, createdAt: s.createdAt }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function load(id) {
  if (!isId(id) || !fs.existsSync(file(id))) throw Object.assign(new Error('Session not found'), { status: 404 });
  return JSON.parse(fs.readFileSync(file(id), 'utf8'));
}

export function save(session) {
  fs.writeFileSync(file(session.id), JSON.stringify(session, null, 2));
  return session;
}

// Serialize read-modify-write per session so concurrent background image jobs don't clobber each other.
const locks = new Map();
export function update(id, fn) {
  const prev = locks.get(id) || Promise.resolve();
  const next = prev.then(async () => {
    const s = load(id);
    const r = await fn(s);
    save(s);
    return r === undefined ? s : r;
  });
  locks.set(id, next.catch(() => {}));
  return next;
}
