// [tool execute] r11 -> r12 (P2) and r28 -> r29 (P4): run programs on the example inputs.
// node:vm isolates globals and enforces a timeout; it is not a security boundary (local use only).
import vm from 'node:vm';
import type { Run, RunResult } from '../shared/types.ts';
import { entryName } from '../shared/js.ts';

const fmt = (v: unknown) => {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return JSON.stringify(v);
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
};

export function runProgram(id: string, code: string, examples: unknown[][], timeoutMs = 1000): Run {
  const name = entryName(code);
  const results: RunResult[] = [];
  if (!name) return { id, code, results: [{ input: [], error: 'no entry function found', ms: 0 }] };
  for (const input of examples.length ? examples : [[]]) {
    const ctx = vm.createContext({ __args: structuredClone(input) });
    const t0 = performance.now();
    try {
      vm.runInContext(code, ctx, { timeout: timeoutMs });
      const out = vm.runInContext(`${name}(...__args)`, ctx, { timeout: timeoutMs });
      results.push({ input, output: fmt(out), ms: performance.now() - t0 });
    } catch (e) {
      results.push({ input, error: (e as Error)?.message ?? String(e), ms: performance.now() - t0 });
    }
  }
  return { id, code, results };
}

export function runPrograms(programs: { id: string; code: string }[], examples: unknown[][]): Run[] {
  return programs.map((p) => runProgram(p.id, p.code, examples));
}
