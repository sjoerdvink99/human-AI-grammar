// tool_1: code execution environment (Python subprocess running runner.py).
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ROOT, DATA_DIR, PLOT_DIR, state, topoOrder, getNode, parentsOf, funcName, varName } from './state.js';

const RUNNER = path.join(ROOT, 'server', 'python', 'runner.py');
const PYTHON = process.env.PYTHON || 'python3';

export function runPython(job, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [RUNNER], { cwd: DATA_DIR });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('execution timed out')); }, timeoutMs);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.error && !job.mode?.startsWith('explore')) return reject(new Error(res.error));
        resolve(res);
      } catch { reject(new Error(`runner failed: ${err.slice(-1500) || out.slice(-500)}`)); }
    });
    child.stdin.end(JSON.stringify(job));
  });
}

/** Job description of the current graph, in dependency order. */
export function graphJob(overrides = {}) {
  if (!state.dataset) throw new Error('Load a dataset first.');
  const nodes = topoOrder().map(id => {
    const n = getNode(id);
    const o = overrides[id] || {};
    return {
      id, kind: n.kind, func: funcName(n), var: varName(n),
      code: o.code ?? n.code, outputType: o.outputType ?? n.outputType, parents: parentsOf(id),
    };
  });
  return { dataset_path: state.dataset.path, out_dir: PLOT_DIR, nodes };
}

/** [tool_1 execute]: run the graph in dependency order and store node_values / node_plots on nodes. */
export async function executeGraph() {
  const res = await runPython({ ...graphJob(), mode: 'run_graph' });
  applyNodeResults(res.nodeResults);
  return res.nodeResults;
}

export function applyNodeResults(nodeResults) {
  for (const [id, r] of Object.entries(nodeResults || {})) {
    const n = getNode(id);
    if (!n) continue;
    n.result = { ...r, at: new Date().toISOString() };
    if (r.plot) n.result.plotHash = crypto.createHash('sha1').update(r.plot).digest('hex').slice(0, 12);
  }
}

export async function profileDataset(p) {
  const res = await runPython({ mode: 'profile', dataset_path: p });
  return res.profile;
}

export function plotPath(nodeId) {
  const p = path.join(PLOT_DIR, `plot_${nodeId}.png`);
  return fs.existsSync(p) ? p : null;
}
