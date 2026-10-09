// tool_2 execute: run analysis code (r4) and collect figures (r11*) plus printed output.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const RUNNER = `
import sys, io, base64, json, traceback, contextlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
DATA_PATH = sys.argv[2]
code = open(sys.argv[1]).read()
buf = io.StringIO()
error = None
with contextlib.redirect_stdout(buf):
    try:
        exec(compile(code, "analysis.py", "exec"), {"__name__": "__main__", "DATA_PATH": DATA_PATH})
    except Exception:
        error = traceback.format_exc(limit=4)
figures = []
for num in plt.get_fignums():
    fig = plt.figure(num)
    b = io.BytesIO()
    fig.savefig(b, format="png", dpi=96, bbox_inches="tight")
    title = fig._suptitle.get_text() if fig._suptitle else (fig.axes[0].get_title() if fig.axes else "")
    figures.append({"title": title, "png": base64.b64encode(b.getvalue()).decode()})
sys.__stdout__.write(json.dumps({"stdout": buf.getvalue()[-20000:], "error": error, "figures": figures}))
`;

export async function executePython(code, dataPath, timeoutMs = 60000) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sysx-'));
  const codeFile = path.join(dir, 'analysis.py');
  const runner = path.join(dir, 'runner.py');
  await fs.writeFile(codeFile, code);
  await fs.writeFile(runner, RUNNER);
  try {
    return await new Promise((resolve) => {
      const child = spawn(process.env.PYTHON || 'python3', ['-I', runner, codeFile, dataPath], { cwd: dir, env: { ...process.env, MPLBACKEND: 'Agg' } });
      let out = '';
      let err = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('close', () => {
        clearTimeout(timer);
        try { resolve(JSON.parse(out)); } catch { resolve({ stdout: '', error: err.slice(-4000) || 'Execution failed or timed out', figures: [] }); }
      });
    });
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
