// Persistence: an append-only log of runs, playground rounds and refinements, snapshotted to data/store.json.
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.STORE_FILE || path.resolve('data/store.json');
let records = [];
try { records = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { records = []; }

const KINDS = ['fixed_run', 'dynamic_run', 'playground_round', 'refinement'];

export function addRecord(kind, data) {
  if (!KINDS.includes(kind)) throw new Error(`unknown record kind ${kind}`);
  const rec = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind, at: new Date().toISOString(), ...data };
  records.push(rec);
  if (process.env.STORE_FILE !== ':memory:') {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(records, null, 2));
  }
  return rec;
}

export function listRecords(kind) { return kind ? records.filter((r) => r.kind === kind) : records; }
