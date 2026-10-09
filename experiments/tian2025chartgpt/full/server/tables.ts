import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import { extractTableContext, rowsToTable } from '../shared/tableContext.ts';
import { composeSpec } from '../shared/config.ts';
import type { Table, TableContext, Triplet } from '../shared/types.ts';
import { SEED_TRIPLETS } from '../data/seed/nvbench_triplets.ts';

export const DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
const TABLE_DIR = path.join(DATA_DIR, 'seed', 'tables');

const NAMES: Record<string, string> = { sales: 'Sales orders', employees: 'Employees', weather: 'Weekly weather' };

export const TABLES: Table[] = readdirSync(TABLE_DIR)
  .filter((f) => f.endsWith('.csv'))
  .sort()
  .map((f) => {
    const id = f.replace(/\.csv$/, '');
    const parsed = Papa.parse<Record<string, unknown>>(readFileSync(path.join(TABLE_DIR, f), 'utf8'), {
      header: true,
      skipEmptyLines: true,
    });
    return rowsToTable(id, NAMES[id] ?? id, parsed.meta.fields ?? [], parsed.data);
  });

export const CONTEXTS: Record<string, TableContext> = Object.fromEntries(TABLES.map((t) => [t.id, extractTableContext(t)]));

/** nvbench_triplets_1 */
export const NVBENCH_TRIPLETS: Triplet[] = SEED_TRIPLETS.map((s) => ({
  id: s.id,
  tableId: s.tableId,
  utterance: s.utterance,
  spec: composeSpec(s.answers, CONTEXTS[s.tableId]),
  source: 'nvbench',
}));
