// tool_2 execute: run Python analysis code against a dataset and collect matplotlib figures.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ExecutionResult } from "../shared/types.ts";

const PYTHON = process.env.PYTHON_BIN || "python3";

function run(args: string[], input: string, cwd: string, timeoutMs: number) {
  return new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve) => {
    const child = spawn(PYTHON, args, { cwd, env: { ...process.env, MPLBACKEND: "Agg" } });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.end(input);
  });
}

/** Validates generated code (used on every model output of medium `formal`). Returns an error message or null. */
export async function checkPythonSyntax(code: string): Promise<string | null> {
  const r = await run(["-I", "-c", "import ast,sys; ast.parse(sys.stdin.read())"], code, tmpdir(), 15_000);
  if (r.code === 0) return null;
  const lines = r.stderr.trim().split("\n");
  return lines.slice(-3).join("\n");
}

const HARNESS = `
import sys, os, traceback
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
import numpy as np
plt.show = lambda *a, **k: None
df = pd.read_csv(sys.argv[1])
for _c in df.columns:
    if "date" in _c.lower() or _c.lower() in ("time", "timestamp"):
        try:
            df[_c] = pd.to_datetime(df[_c])
        except Exception:
            pass
_code = open(sys.argv[2]).read()
_err = None
try:
    exec(compile(_code, "analysis.py", "exec"), {"__name__": "__main__", "df": df, "pd": pd, "np": np, "plt": plt})
except Exception:
    _err = traceback.format_exc(limit=-3)
for _i, _n in enumerate(plt.get_fignums()):
    plt.figure(_n).savefig(os.path.join(sys.argv[3], f"plot_{_i:03d}.png"), dpi=100, bbox_inches="tight")
if _err:
    sys.stderr.write(_err)
    sys.exit(3)
`;

export async function executePython(code: string, csvPath: string): Promise<ExecutionResult> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    const codePath = path.join(dir, "analysis.py");
    const harnessPath = path.join(dir, "harness.py");
    await writeFile(codePath, code);
    await writeFile(harnessPath, HARNESS);
    const r = await run(["-I", harnessPath, path.resolve(csvPath), codePath, dir], "", dir, 60_000);
    const files = (await readdir(dir)).filter((f) => f.startsWith("plot_")).sort();
    const plots = await Promise.all(files.map(async (f) => (await readFile(path.join(dir, f))).toString("base64")));
    let error: string | null = null;
    if (r.timedOut) error = "Execution timed out after 60 s.";
    else if (r.code !== 0) error = r.stderr.trim() || `Python exited with code ${r.code}`;
    return { plots, stdout: r.stdout.slice(0, 20_000), stderr: r.code === 0 ? r.stderr.slice(0, 5000) : "", error };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
