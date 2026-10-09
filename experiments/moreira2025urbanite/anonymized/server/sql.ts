// tool_2 — deterministic SQL execution on an in-memory SQLite database (sql.js).
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { Cell, Dataset, Edge, PipelineNode, TableResult } from '../shared/types.ts';

let SQL: SqlJsStatic | null = null;
async function sql(): Promise<SqlJsStatic> {
  if (!SQL) SQL = await initSqlJs();
  return SQL;
}

const quoteIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;

function isNumericColumn(rows: Cell[][], i: number): boolean {
  let seen = false;
  for (const r of rows) {
    const v = r[i];
    if (v === null || v === '') continue;
    if (typeof v === 'number') { seen = true; continue; }
    if (!/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(String(v).trim())) return false;
    seen = true;
  }
  return seen;
}

async function loadDataset(ds: Dataset): Promise<Database> {
  const db = new (await sql()).Database();
  const numeric = ds.columns.map((_, i) => isNumericColumn(ds.rows, i));
  const colDefs = ds.columns.map((c, i) => `${quoteIdent(c)} ${numeric[i] ? 'REAL' : 'TEXT'}`).join(', ');
  db.run(`CREATE TABLE data (${colDefs})`);
  const stmt = db.prepare(`INSERT INTO data VALUES (${ds.columns.map(() => '?').join(',')})`);
  db.run('BEGIN');
  for (const r of ds.rows) {
    stmt.run(ds.columns.map((_, i) => {
      const v = r[i] ?? null;
      if (v === null || v === '') return null;
      return numeric[i] ? Number(v) : String(v);
    }));
  }
  db.run('COMMIT');
  stmt.free();
  return db;
}

const MAX_ROWS = 2000;

function runQuery(db: Database, query: string): TableResult {
  const res = db.exec(query);
  if (res.length === 0) return { columns: [], rows: [] };
  const last = res[res.length - 1];
  return { columns: last.columns, rows: last.values.slice(0, MAX_ROWS).map((r) => r.map((v) => (v instanceof Uint8Array ? '[blob]' : v)) as Cell[]) };
}

/** P10: execute step code (r16) on dataset (r22) → r23. */
export async function executeSql(query: string, ds: Dataset): Promise<TableResult> {
  const db = await loadDataset(ds);
  try {
    return runQuery(db, query);
  } finally {
    db.close();
  }
}

/** Topological order of pipeline nodes. Throws on cycles. */
export function topoOrder(ids: string[], edges: Edge[]): string[] {
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const e of edges) if (indeg.has(e.to) && indeg.has(e.from)) indeg.set(e.to, indeg.get(e.to)! + 1);
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const order: string[] = [];
  while (queue.length) {
    const n = queue.shift()!;
    order.push(n);
    for (const e of edges) if (e.from === n && indeg.has(e.to)) {
      indeg.set(e.to, indeg.get(e.to)! - 1);
      if (indeg.get(e.to) === 0) queue.push(e.to);
    }
  }
  if (order.length !== ids.length) throw new Error('Pipeline graph has a cycle');
  return order;
}

/** P2: execute a user-composed pipeline (r10 + r11) on r9 → r12 (output of the last node). */
export async function executePipeline(nodes: PipelineNode[], edges: Edge[], ds: Dataset): Promise<{ output: TableResult; outputNode: string; previews: Record<string, TableResult> }> {
  const db = await loadDataset(ds);
  try {
    const order = topoOrder(nodes.map((n) => n.id), edges);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const previews: Record<string, TableResult> = {};
    for (const id of order) {
      const node = byId.get(id)!;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) throw new Error(`Invalid node name "${id}" (use letters, digits, _)`);
      try {
        db.run(`CREATE VIEW ${quoteIdent(id)} AS ${node.sql.trim().replace(/;\s*$/, '')}`);
        const p = runQuery(db, `SELECT * FROM ${quoteIdent(id)} LIMIT 20`);
        previews[id] = p;
      } catch (e) {
        throw new Error(`Node "${id}": ${e instanceof Error ? e.message : e}`);
      }
    }
    const outputNode = order[order.length - 1];
    return { output: runQuery(db, `SELECT * FROM ${quoteIdent(outputNode)}`), outputNode, previews };
  } finally {
    db.close();
  }
}
