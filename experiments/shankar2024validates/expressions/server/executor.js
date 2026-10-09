// [tool_2 execute]: runs code assertions (artifact formal) against pipeline pairs.
// node:vm isolates globals and enforces a time limit; it is not a security sandbox,
// so only run assertion code you have reviewed (the UI shows every assertion's code).
import vm from 'node:vm';

const TIMEOUT_MS = 500;

export function compileAssertion(code) {
  const ctx = vm.createContext(Object.create(null));
  vm.runInContext(`"use strict"; ${code}\n;globalThis.__assert = typeof assert === 'function' ? assert : undefined;`, ctx, { timeout: TIMEOUT_MS });
  const fn = ctx.__assert;
  if (typeof fn !== 'function') throw new Error('code must define function assert(input, output, prompt)');
  return { fn, ctx };
}

export function runAssertion(code, pair, prompt = '') {
  try {
    const { ctx } = compileAssertion(code);
    ctx.__args = [String(pair.input ?? ''), String(pair.output ?? ''), String(prompt ?? '')];
    const result = vm.runInContext('__assert(...__args)', ctx, { timeout: TIMEOUT_MS });
    return { pass: Boolean(result), detail: '' };
  } catch (e) {
    // An assertion that throws counts as a failure, with the error recorded.
    return { pass: false, detail: `error: ${e.message}` };
  }
}

export function tool2_executeCodeAssertions(codeAssertions, pairs, prompt) {
  const rows = [];
  for (const a of codeAssertions) {
    for (const p of pairs) rows.push({ assertionId: a.id, pairId: p.id, ...runAssertion(a.code, p, prompt) });
  }
  return rows; // code_results_1
}
