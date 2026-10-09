// Dataset store: r5 specs reference data as {"url": "datasets/<name>.json"}, so a spec is executable on its own.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Row, VegaLiteSpec } from '../shared/types';

export const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
export const DATASET_DIR = path.join(DATA_DIR, 'datasets');
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function datasetPath(name: string) {
  if (!NAME.test(name)) throw new Error(`Invalid dataset name "${name}"`);
  return path.join(DATASET_DIR, `${name}.json`);
}

export async function loadSpecRows(spec: VegaLiteSpec): Promise<Row[]> {
  const d = spec.data;
  if (Array.isArray(d?.values)) return d.values;
  if (typeof d?.url === 'string') {
    const m = d.url.match(/^\/?datasets\/([^/]+)\.json$/);
    if (!m) throw new Error(`Only datasets/<name>.json URLs are supported, got "${d.url}"`);
    return JSON.parse(await fs.readFile(datasetPath(m[1]), 'utf8'));
  }
  throw new Error('Spec has no data (expected data.url or data.values)');
}

export async function saveDataset(name: string, rows: Row[]) {
  await fs.mkdir(DATASET_DIR, { recursive: true });
  await fs.writeFile(datasetPath(name), JSON.stringify(rows));
  return `datasets/${name}.json`;
}
