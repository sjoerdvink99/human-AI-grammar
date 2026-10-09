// tool execute (process 5): run user evaluation code against each response in a sandbox.
import vm from 'node:vm';

export interface ExecResponse {
  text: string;
  prompt: string;
  model: string;
  vars: Record<string, string>;
  metavars: Record<string, string>;
}

export interface ExecResult {
  scores: (number | null)[];
  errors: (string | null)[];
}

export function executeEvaluationCode(code: string, responses: ExecResponse[]): ExecResult {
  const scores: (number | null)[] = [];
  const errors: (string | null)[] = [];
  let script: vm.Script;
  try {
    script = new vm.Script(`${code}\n;typeof evaluate === 'function' ? evaluate(__response) : (() => { throw new Error('Define a function evaluate(response)'); })()`);
  } catch (e) {
    const msg = `Syntax error: ${(e as Error).message}`;
    return { scores: responses.map(() => null), errors: responses.map(() => msg) };
  }
  for (const r of responses) {
    try {
      const ctx = vm.createContext({ __response: Object.freeze({ ...r }), Math, JSON, String, Number, RegExp, Array, Object });
      const out = script.runInContext(ctx, { timeout: 1000 });
      const n = typeof out === 'boolean' ? (out ? 1 : 0) : Number(out);
      if (!Number.isFinite(n)) {
        scores.push(null);
        errors.push(`evaluate() returned ${JSON.stringify(out)}, expected a number or boolean`);
      } else {
        scores.push(n);
        errors.push(null);
      }
    } catch (e) {
      scores.push(null);
      errors.push((e as Error).message);
    }
  }
  return { scores, errors };
}
