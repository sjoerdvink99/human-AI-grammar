// File-backed persistence for r1 (gallery), r2 (likes), r5 (catalog) and runs.
import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from './paths.js';

const readJson = (f, dflt) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : dflt);
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));

const urlFor = (abs) => '/data/' + path.relative(PATHS.data, abs).split(path.sep).join('/');

/** r1: inspiration gallery items. */
export function listGallery() {
  return readJson(path.join(PATHS.gallery, 'gallery.json'), []).map((g) => {
    const abs = path.join(PATHS.gallery, g.file);
    return { ...g, path: abs, url: urlFor(abs) };
  });
}

/** r5: shop catalog items. */
export function listCatalog() {
  return readJson(path.join(PATHS.catalog, 'catalog.json'), []).map((c) => {
    const abs = path.join(PATHS.catalog, c.file);
    return { ...c, path: abs, url: urlFor(abs) };
  });
}

export function addCatalogItem(item) {
  const f = path.join(PATHS.catalog, 'catalog.json');
  const items = readJson(f, []);
  items.push(item);
  writeJson(f, items);
}

export function addGalleryItem(item) {
  const f = path.join(PATHS.gallery, 'gallery.json');
  const items = readJson(f, []);
  items.push(item);
  writeJson(f, items);
}

function loadState() {
  return readJson(PATHS.state, { likes: [], catalogUse: {} });
}

/** r2: ids of liked gallery items (human_1 select). */
export function getLikes() {
  return loadState().likes;
}

export function setLikes(ids) {
  const known = new Set(listGallery().map((g) => g.id));
  const s = loadState();
  s.likes = [...new Set(ids)].filter((id) => known.has(id));
  writeJson(PATHS.state, s);
  return s.likes;
}

export function getCatalogUse() {
  return loadState().catalogUse || {};
}

export function bumpCatalogUse(id) {
  const s = loadState();
  s.catalogUse = s.catalogUse || {};
  s.catalogUse[id] = (s.catalogUse[id] || 0) + 1;
  writeJson(PATHS.state, s);
}

export function samplePhotos() {
  return fs.readdirSync(PATHS.samples).filter((f) => f.endsWith('.png')).map((f) => {
    const abs = path.join(PATHS.samples, f);
    return { id: 'sample:' + f, name: f.replace('.png', ''), path: abs, url: urlFor(abs) };
  });
}

export function uploadedPhoto(file) {
  const abs = path.join(PATHS.uploads, path.basename(file));
  if (!fs.existsSync(abs)) return null;
  return { id: 'upload:' + path.basename(file), name: path.basename(file), path: abs, url: urlFor(abs) };
}

export function saveRun(run) {
  writeJson(path.join(PATHS.runs, `${run.id}.json`), run);
}

export function loadRun(id) {
  const f = path.join(PATHS.runs, `${path.basename(id)}.json`);
  return fs.existsSync(f) ? readJson(f) : null;
}

export function listRuns() {
  return fs.readdirSync(PATHS.runs).filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(PATHS.runs, f)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export { urlFor };
