// tool_4 execute: runs python_code in a separate python3 process with pandas.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.py');
const TIMEOUT_MS = Number(process.env.EXEC_TIMEOUT_MS ?? 30000);

/**
 * tables: [{name, columns, rows}], pythonCode: string, outputs: string[] (script output names, in order)
 * Returns { ok, error, resultTables: [{name, columns, rows, totalRows}] }
 */
export function executePython({ tables, pythonCode, outputs }) {
  const payload = JSON.stringify({
    tables: Object.fromEntries(tables.map((t) => [t.name, { columns: t.columns, rows: t.rows }])),
    code: pythonCode,
    outputs,
  });
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON || 'python3', ['-I', RUNNER], { cwd: os.tmpdir() });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return resolve({ ok: false, error: `execution stopped after ${TIMEOUT_MS} ms`, resultTables: [] });
      try {
        const res = JSON.parse(out);
        const resultTables = (outputs ?? Object.keys(res.tables)).filter((n) => res.tables[n]).map((n) => ({ name: n, ...res.tables[n] }));
        resolve({ ok: res.ok, error: res.error, resultTables });
      } catch {
        resolve({ ok: false, error: (err || out || `python exited with ${code}`).slice(0, 2000), resultTables: [] });
      }
    });
    child.stdin.end(payload);
  });
}
