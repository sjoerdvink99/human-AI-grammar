import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

export const PATHS = {
  root: ROOT,
  data: DATA,
  gallery: path.join(DATA, 'gallery'), // r1
  catalog: path.join(DATA, 'catalog'), // r5
  samples: path.join(DATA, 'samples'), // sample r3
  uploads: path.join(DATA, 'uploads'), // uploaded r3
  results: path.join(DATA, 'results'), // r16
  runs: path.join(DATA, 'runs'),
  state: path.join(DATA, 'state.json'), // r2 (likes) + catalog usage
};
