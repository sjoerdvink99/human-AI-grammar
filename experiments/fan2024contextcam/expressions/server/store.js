// JSON-file persistence: conversation history, image versions, preferences.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const FILE = path.join(DATA_DIR, 'store.json');

const empty = () => ({ history: [], images: {}, preferences: null, preferencesAtHistory: 0 });
let state = null;

function load() {
  if (state) return state;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  try { state = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { state = empty(); }
  return state;
}
function save() { fs.writeFileSync(FILE, JSON.stringify(state, null, 2)); }

/** Append a turn to conversation_history. */
export function logTurn(process, speaker, kind, text) {
  load().history.push({ t: new Date().toISOString(), process, speaker, kind, text: String(text).slice(0, 2000) });
  save();
}
export function getHistory() { return load().history; }

/** conversation_history_1 rendered as language. */
export function renderHistory(limit = 200) {
  return getHistory().slice(-limit).map((h) => `[${h.t.slice(0, 16)}] ${h.speaker} (${h.kind}): ${h.text}`).join('\n');
}

/** image_1 with versions: each version {version, svg, caption?, via?} */
export function createImage(id, svg, meta = {}) {
  load().images[id] = { id, versions: [{ version: 1, svg, ...meta }] };
  save();
  return load().images[id];
}
export function addImageVersion(id, svg, meta = {}) {
  const img = load().images[id];
  if (!img) throw new Error('unknown image');
  img.versions.push({ version: img.versions.length + 1, svg, ...meta });
  save();
  return img;
}
export function updateLatest(id, patch) {
  const img = load().images[id];
  Object.assign(img.versions[img.versions.length - 1], patch);
  save();
  return img;
}
export function getImage(id) { return load().images[id] || null; }

export function getPreferences() { return { preferences: load().preferences, historyCount: load().history.length, learnedAt: load().preferencesAtHistory }; }
export function setPreferences(p) { load().preferences = p; state.preferencesAtHistory = state.history.length; save(); }

export function resetForTests() { state = empty(); }
