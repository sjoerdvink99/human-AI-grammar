// Deterministic server-side tools that need Python.
//   tool_2 evaluate: run r10 on r1 and report r11
//   tool_4 execute:  run r14 on r1 and collect r15
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.py');
const PY = process.env.SYSTEMX_PYTHON || 'python3';
const TIMEOUT_MS = 30000;

function runPython(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, [RUNNER], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('code execution timed out (30s)')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.fatal) return reject(new Error(res.fatal));
        resolve(res);
      } catch { reject(new Error(`python runner failed: ${err || out}`.slice(0, 2000))); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

const tablePayload = (tables) => tables.map((t) => ({ name: t.name, csv: t.csv }));

// tool_2 evaluate: r1 + r10 -> r11
export function evaluateCode({ tables, code }) {
  return runPython({ mode: 'evaluate', code, tables: tablePayload(tables) });
}

// tool_4 execute: r1 + r14 -> r15*
export function executeTraced({ tables, tracedCode }) {
  return runPython({ mode: 'execute', code: tracedCode, tables: tablePayload(tables) });
}
