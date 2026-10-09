// tool_4 = Python code execution. Runs python_code_1 in a subprocess on copies of tables_1.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = join(dirname(fileURLToPath(import.meta.url)), '..', 'runtime', 'runner.py');
const PYTHON = process.env.PYTHON || 'python3';

/**
 * @param {string} code python_code_1
 * @param {{name, columns, rows}[]} tables tables_1 (copied, never mutated)
 * @returns {Promise<{ok:boolean, error:string|null, stdout:string, tables:object[]}>} result_tables_1
 */
export async function executePython(code, tables, timeoutMs = 20000) {
  const dir = await mkdtemp(join(tmpdir(), 'systemx-'));
  const job = join(dir, 'job.json');
  await writeFile(job, JSON.stringify({ code, tables: structuredClone(tables) }));
  try {
    const out = await new Promise((resolve, reject) => {
      const child = spawn(PYTHON, ['-I', RUNNER, job], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
      let so = '', se = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('execution timed out')); }, timeoutMs);
      child.stdout.on('data', (d) => (so += d));
      child.stderr.on('data', (d) => (se += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', () => { clearTimeout(timer); so ? resolve(so) : reject(new Error(se.slice(-1500) || 'no output from Python')); });
    });
    return JSON.parse(out);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
