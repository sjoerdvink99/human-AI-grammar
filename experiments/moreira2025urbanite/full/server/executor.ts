// tool_2: Python code execution service. Each Python node runs in its own isolated `python3 -I`
// subprocess in a fresh temp directory with a timeout. Vis nodes are "executed" by binding the
// upstream table into their declarative spec.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logicLanguage, type Dataflow, type ExecutionResult, type FlowNode, type TableData } from '../src/types';
import { executionPlan } from './orchestrator';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.py');
const PYTHON = process.env.PYTHON || 'python3';
export const DATA_DIRS = [path.resolve('data/samples'), path.resolve('data/uploads')];
const TIMEOUT_MS = 30_000;
const CLIENT_ROWS = 5000;

interface FullOutput {
  hash: string;
  table: TableData; // all rows
}
/** server-side cache of full node outputs, keyed by node id, validated by content hash */
const cache = new Map<string, FullOutput>();

function nodeHash(node: FlowNode, inputHashes: string[]): string {
  return crypto.createHash('sha1').update(JSON.stringify([node.type, node.logic, inputHashes])).digest('hex');
}

/** Run a Python body with the given input tables. */
export async function runPython(code: string, inputs: TableData[]): Promise<{ table?: TableData; error?: string; stdout: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
  try {
    const inputFiles = inputs.map((t, i) => {
      const fn = `input_${i}.json`;
      fs.writeFileSync(path.join(dir, fn), JSON.stringify(t.rows));
      return fn;
    });
    fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ code, inputs: inputFiles, data_dirs: DATA_DIRS }));
    await new Promise<void>((resolve, reject) => {
      const child = spawn(PYTHON, ['-I', RUNNER, dir], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '', HOME: dir } });
      let err = '';
      child.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`execution timed out after ${TIMEOUT_MS / 1000}s`));
      }, TIMEOUT_MS);
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (!fs.existsSync(path.join(dir, 'result.json'))) reject(new Error(`runner exited ${code}: ${err.slice(-1500)}`));
        else resolve();
      });
    });
    const res = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
    if (!res.ok) return { error: res.error, stdout: res.stdout };
    const rows = JSON.parse(fs.readFileSync(res.rows_file, 'utf8'));
    return { table: { columns: res.columns, dtypes: res.dtypes, rows, total_rows: res.total_rows }, stdout: res.stdout };
  } catch (e) {
    return { error: (e as Error).message, stdout: '' };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function bindSpec(node: FlowNode, input: TableData | undefined): { spec?: unknown; error?: string } {
  let spec: any;
  try {
    spec = JSON.parse(node.logic);
  } catch (e) {
    return { error: `Specification is not valid JSON: ${(e as Error).message}` };
  }
  if (!input) return { error: 'Visualization node has no input data — connect it to an upstream node.' };
  const rows = input.rows.slice(0, 20000);
  if (node.type === 'vis_map') {
    if (spec?.type !== 'urban_map' || !Array.isArray(spec.layers)) return { error: 'Map spec must have type "urban_map" and a "layers" array.' };
    for (const l of spec.layers) {
      for (const k of ['lat', 'lon', 'height', 'color'] as const) {
        if (l[k] && !input.columns.includes(l[k])) return { error: `Layer field "${l[k]}" (${k}) is not a column of the input: ${input.columns.join(', ')}` };
      }
    }
    return { spec: { ...spec, data: rows } };
  }
  const { data: _ignored, ...rest } = spec;
  const composite = ['concat', 'hconcat', 'vconcat', 'facet', 'repeat'].some((k) => k in rest) || 'column' in (rest.encoding ?? {}) || 'row' in (rest.encoding ?? {});
  // single views fill the inspector width; composite views keep their own sizing (the panel scrolls)
  const sizing = composite ? {} : { width: 'container', autosize: { type: 'fit-x', contains: 'padding' } };
  return { spec: { $schema: 'https://vega.github.io/schema/vega-lite/v5.json', ...rest, ...sizing, data: { values: rows } } };
}

function clientTable(t: TableData): TableData {
  return { ...t, rows: t.rows.slice(0, CLIENT_ROWS) };
}

/**
 * P2 / P10 [tool_2 execute]: execute a node (and any upstream nodes whose outputs are stale).
 * Returns the result for every node in the plan, so the UI can show statuses.
 */
export async function executeNode(flow: Dataflow, nodeId: string): Promise<Record<string, ExecutionResult>> {
  const results: Record<string, ExecutionResult> = {};
  const hashes = new Map<string, string>();
  for (const id of executionPlan(flow, nodeId)) {
    const node = flow.nodes.find((n) => n.id === id)!;
    const ups = flow.edges.filter((e) => e.target === id).map((e) => e.source);
    const failedUp = ups.find((u) => results[u] && !results[u].ok);
    if (failedUp) {
      results[id] = { ok: false, error: `Upstream node ${failedUp} failed.`, duration_ms: 0 };
      continue;
    }
    const hash = nodeHash(node, ups.map((u) => hashes.get(u) ?? ''));
    hashes.set(id, hash);
    const inputs = ups.map((u) => cache.get(u)?.table).filter(Boolean) as TableData[];
    const started = Date.now();

    if (logicLanguage(node.type) === 'json') {
      const { spec, error } = bindSpec(node, inputs[0]);
      if (error) results[id] = { ok: false, error, duration_ms: Date.now() - started };
      else {
        cache.set(id, { hash, table: inputs[0] });
        results[id] = { ok: true, rendered_spec: spec, output: clientTable(inputs[0]), duration_ms: Date.now() - started };
      }
      continue;
    }

    const cached = cache.get(id);
    if (cached && cached.hash === hash && id !== nodeId) {
      results[id] = { ok: true, output: clientTable(cached.table), duration_ms: 0 };
      continue;
    }
    if (!node.logic.trim()) {
      results[id] = { ok: false, error: 'Node has no code yet. Generate or write its implementation first.', duration_ms: 0 };
      continue;
    }
    const run = await runPython(node.logic, inputs);
    if (run.table) {
      cache.set(id, { hash, table: run.table });
      results[id] = { ok: true, output: clientTable(run.table), stdout: run.stdout, duration_ms: Date.now() - started };
    } else {
      cache.delete(id);
      results[id] = { ok: false, error: run.error, stdout: run.stdout, duration_ms: Date.now() - started };
    }
  }
  return results;
}

/** Cached outputs of a node's upstream nodes (for model prompts describing expected inputs). */
export function cachedOutputs(ids: string[]): Record<string, TableData | undefined> {
  return Object.fromEntries(ids.map((id) => [id, cache.get(id)?.table]));
}
