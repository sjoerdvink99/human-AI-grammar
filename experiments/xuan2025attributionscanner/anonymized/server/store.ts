// File-based persistence under data/.
import fs from 'node:fs';
import path from 'node:path';
import type { Analysis, Annotation, DatasetInfo, Image, ModelVersion, RawConcepts } from './types.ts';

export const DATA = path.resolve(process.env.DATA_DIR ?? 'data');
const p = (...s: string[]) => path.join(DATA, ...s);

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}
function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

export function listDatasets(): string[] {
  const dir = p('datasets');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'labels.csv')));
}

export function imageDir(ds: string) {
  return p('datasets', ds, 'images');
}
export function augmentedDir(ds: string) {
  return p('augmented', ds);
}

export function loadDataset(ds: string): DatasetInfo {
  const root = p('datasets', ds);
  const cfg = readJson<{ classes: string[]; concepts: string[] }>(path.join(root, 'concepts.json'), {
    classes: [],
    concepts: [],
  });
  const [header, ...lines] = fs.readFileSync(path.join(root, 'labels.csv'), 'utf8').trim().split('\n');
  const cols = header.split(',');
  const images: Image[] = lines.map((line) => {
    const v = line.split(',');
    const row = Object.fromEntries(cols.map((c, i) => [c, v[i]]));
    const { id, file, label, split, ...meta } = row;
    return { id, file, label, split: split === 'train' ? 'train' : 'test', meta };
  });
  const classes = cfg.classes.length ? cfg.classes : [...new Set(images.map((i) => i.label))];
  return { name: ds, classes, concepts: cfg.concepts, images };
}

// r3 model versions
export function listModels(ds: string): ModelVersion[] {
  const dir = p('models', ds);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^v\d+\.json$/.test(f))
    .map((f) => readJson<ModelVersion>(path.join(dir, f), null as unknown as ModelVersion))
    .sort((a, b) => a.version - b.version);
}
export function getModel(ds: string, version: number): ModelVersion {
  const m = listModels(ds).find((x) => x.version === version);
  if (m) return m;
  if (version !== 1) throw new Error(`model v${version} not found`);
  // r3_1: the initial model relies on every concept equally.
  const info = loadDataset(ds);
  const init: ModelVersion = { version: 1, weights: info.concepts.map(() => 1), createdAt: new Date().toISOString() };
  saveModel(ds, init);
  return init;
}
export function saveModel(ds: string, m: ModelVersion) {
  writeJson(p('models', ds, `v${m.version}.json`), m);
}

// Backbone cache (raw concept activations do not depend on r3).
export function loadRawCache(ds: string): Record<string, RawConcepts> {
  return readJson(p('cache', ds, 'raw.json'), {});
}
export function saveRawCache(ds: string, cache: Record<string, RawConcepts>) {
  writeJson(p('cache', ds, 'raw.json'), cache);
}

// Analyses (one per model version)
export function saveAnalysis(a: Analysis) {
  writeJson(p('runs', a.dataset, `v${a.modelVersion}.json`), a);
}
export function loadAnalysis(ds: string, version: number): Analysis | null {
  return readJson<Analysis | null>(p('runs', ds, `v${version}.json`), null);
}
export function listAnalyses(ds: string): number[] {
  const dir = p('runs', ds);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((f) => /^v(\d+)\.json$/.exec(f)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b);
}

// r20 annotations, per analysis
export function loadAnnotations(ds: string, version: number): Annotation[] {
  return readJson(p('annotations', ds, `v${version}.json`), []);
}
export function saveAnnotations(ds: string, version: number, anns: Annotation[]) {
  writeJson(p('annotations', ds, `v${version}.json`), anns);
}
