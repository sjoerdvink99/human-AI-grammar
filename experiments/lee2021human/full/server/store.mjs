// JSON-file persistence under data/.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
const PATIENT_DIR = path.join(DATA_DIR, 'patients');

function ensure() {
  for (const d of [DATA_DIR, MEDIA_DIR, PATIENT_DIR]) fs.mkdirSync(d, { recursive: true });
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  ensure();
  fs.writeFileSync(file, JSON.stringify(value));
}

export const store = {
  getTraining: () => readJson(path.join(DATA_DIR, 'training.json')),
  setTraining: (t) => writeJson(path.join(DATA_DIR, 'training.json'), t),
  getModel: () => readJson(path.join(DATA_DIR, 'model.json')),
  setModel: (m) => writeJson(path.join(DATA_DIR, 'model.json'), m),
  listPatients() {
    ensure();
    return fs.readdirSync(PATIENT_DIR).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(PATIENT_DIR, f))).filter(Boolean)
      .sort((a, b) => a.created.localeCompare(b.created));
  },
  getPatient: (id) => (/^[a-z0-9-]+$/i.test(id) ? readJson(path.join(PATIENT_DIR, `${id}.json`)) : null),
  savePatient: (p) => writeJson(path.join(PATIENT_DIR, `${p.id}.json`), p),
  saveMedia(name, buffer) { ensure(); fs.writeFileSync(path.join(MEDIA_DIR, name), buffer); },
};
