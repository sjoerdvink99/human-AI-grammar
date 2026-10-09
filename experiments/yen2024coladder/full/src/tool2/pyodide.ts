// tool_2 execute (process 8): browser-based Python runtime (Pyodide) → plots*.
import type { RunOutput } from '../types.ts';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pyodidePromise: Promise<any> | null = null;

function loadRuntime() {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      const mod = await import(/* @vite-ignore */ `${PYODIDE_URL}pyodide.mjs`);
      return mod.loadPyodide({ indexURL: PYODIDE_URL });
    })();
    pyodidePromise.catch(() => (pyodidePromise = null));
  }
  return pyodidePromise;
}

const PRELUDE = `
import sys
try:
    import matplotlib
    matplotlib.use("AGG")
    import matplotlib.pyplot as _plt
    _plt.close("all")
    _plt.show = lambda *a, **k: None
except ImportError:
    pass
`;

const COLLECT = `
import io, base64, json
_imgs = []
if "matplotlib.pyplot" in sys.modules:
    import matplotlib.pyplot as _plt
    for _n in _plt.get_fignums():
        _b = io.BytesIO()
        _plt.figure(_n).savefig(_b, format="png", bbox_inches="tight", dpi=100)
        _imgs.append(base64.b64encode(_b.getvalue()).decode())
    _plt.close("all")
json.dumps(_imgs)
`;

export async function runPython(code: string, onStatus?: (s: string) => void): Promise<RunOutput> {
  const t0 = performance.now();
  let stdout = '';
  onStatus?.('Loading Python runtime…');
  const py = await loadRuntime();
  py.setStdout({ batched: (s: string) => (stdout += s + '\n') });
  py.setStderr({ batched: (s: string) => (stdout += s + '\n') });
  onStatus?.('Loading packages…');
  await py.loadPackagesFromImports(code, { messageCallback: () => {} });
  onStatus?.('Running…');
  let error: string | undefined;
  try {
    await py.runPythonAsync(PRELUDE);
    await py.runPythonAsync(code, { globals: py.runPython('{"__name__": "__main__"}') });
  } catch (e) {
    error = (e as Error).message;
  }
  let images: string[] = [];
  try {
    images = (JSON.parse(await py.runPythonAsync(COLLECT)) as string[]).map((b) => `data:image/png;base64,${b}`);
  } catch { /* no figures */ }
  return { stdout, error, images, durationMs: Math.round(performance.now() - t0) };
}
