/**
 * P5 [tool execute]: run the user's evaluator code (r25: instruction formal)
 * over each response record and return numeric scores (r26: evaluation numeric)*.
 */
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ExecItem {
  text: string;
  prompt: string;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  model: string;
}
export interface ExecResult {
  value: number | null;
  error?: string;
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function runJavaScript(code: string, items: ExecItem[]): ExecResult[] {
  const ctx = vm.createContext({ Math, JSON, String, Number, Array, Object, RegExp, Date, console: { log() {} } });
  try {
    new vm.Script(`${code}\n;globalThis.__evaluate = typeof evaluate === 'function' ? evaluate : undefined;`).runInContext(ctx, {
      timeout: 1000,
    });
  } catch (e: any) {
    return items.map(() => ({ value: null, error: `Code error: ${e.message}` }));
  }
  if (typeof (ctx as any).__evaluate !== 'function')
    return items.map(() => ({ value: null, error: 'Define a function named evaluate(response).' }));
  return items.map((item) => {
    try {
      (ctx as any).__item = JSON.parse(JSON.stringify(item));
      const out = new vm.Script('__evaluate(__item)').runInContext(ctx, { timeout: 1000 });
      const value = toNumber(out);
      return value === null ? { value: null, error: `evaluate() returned ${JSON.stringify(out)}, not a number or boolean` } : { value };
    } catch (e: any) {
      return { value: null, error: e.message };
    }
  });
}

const PY_RUNNER = `
import json, sys
src = open(sys.argv[1]).read()
items = json.load(sys.stdin)
ns = {}
out = []
try:
    exec(src, ns)
except Exception as e:
    print(json.dumps([{"value": None, "error": "Code error: %s" % e} for _ in items])); sys.exit(0)
fn = ns.get("evaluate")
if not callable(fn):
    print(json.dumps([{"value": None, "error": "Define a function named evaluate(response)."} for _ in items])); sys.exit(0)
for it in items:
    try:
        v = fn(it)
        if isinstance(v, bool): v = 1 if v else 0
        if isinstance(v, (int, float)): out.append({"value": v})
        else: out.append({"value": None, "error": "evaluate() returned %r, not a number or boolean" % (v,)})
    except Exception as e:
        out.append({"value": None, "error": str(e)})
print(json.dumps(out))
`;

export function runPython(code: string, items: ExecItem[]): Promise<ExecResult[]> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
  const runner = path.join(dir, 'runner.py');
  const user = path.join(dir, 'user_code.py');
  fs.writeFileSync(runner, PY_RUNNER);
  fs.writeFileSync(user, code);
  return new Promise((resolve) => {
    const child = spawn('python3', ['-I', runner, user], { cwd: dir });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      try {
        resolve(JSON.parse(out));
      } catch {
        resolve(items.map(() => ({ value: null, error: `Python failed: ${(err || out || 'timeout').slice(0, 300)}` })));
      }
    });
    child.on('error', (e) => resolve(items.map(() => ({ value: null, error: e.message }))));
    child.stdin.write(JSON.stringify(items));
    child.stdin.end();
  });
}

export async function runCode(language: 'javascript' | 'python', code: string, items: ExecItem[]) {
  return language === 'python' ? runPython(code, items) : runJavaScript(code, items);
}
