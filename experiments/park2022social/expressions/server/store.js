// Persistence: a single JSON file. Keeps every design version and every generated round,
// so earlier rounds stay available for comparison after the design is modified.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.SIM_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = path.join(DIR, 'store.json');

const empty = () => ({ designs: [], rounds: [], whatifs: [], moderations: [], multiverses: [], alternatives: [] });

let state = empty();
try {
  state = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
} catch { /* first run */ }

let pending = null;
function save() {
  clearTimeout(pending);
  pending = setTimeout(() => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
  }, 50);
}

export const store = {
  get: () => state,
  add(collection, item) { state[collection].push(item); save(); return item; },
  update(collection, id, patch) {
    const item = state[collection].find((x) => x.id === id);
    if (!item) throw new Error(`${collection} ${id} not found`);
    Object.assign(item, patch);
    save();
    return item;
  },
  find(collection, id) { return state[collection].find((x) => x.id === id); },
  reset() { state = empty(); save(); },
};
