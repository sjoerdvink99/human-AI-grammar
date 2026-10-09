// tool_1 sandbox: runs one student's code against unit tests in an isolated child process.
// Reads {code, fnName, tests:[{name,args,expected}]} from stdin, writes [{test,pass,error,actual}] to stdout.
'use strict';
const vm = require('vm');

let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const { code, fnName, tests } = JSON.parse(input);
  const out = [];
  const ctx = vm.createContext({ console: { log() {}, error() {}, warn() {} } });
  let fn = null;
  let loadError = null;
  try {
    vm.runInContext(`${code}\n;globalThis.__fn = typeof ${fnName} === 'function' ? ${fnName} : undefined;`, ctx, { timeout: 500 });
    fn = ctx.__fn;
    if (typeof fn !== 'function') loadError = `function ${fnName} is not defined`;
  } catch (e) {
    loadError = `${e.name}: ${e.message}`;
  }
  for (const t of tests) {
    if (loadError) { out.push({ test: t.name, pass: false, error: loadError }); continue; }
    try {
      ctx.__args = JSON.parse(JSON.stringify(t.args));
      const actual = vm.runInContext('JSON.stringify(__fn(...__args))', ctx, { timeout: 500 });
      const pass = actual === JSON.stringify(t.expected);
      out.push({ test: t.name, pass, actual: actual === undefined ? 'undefined' : actual, error: pass ? null : `expected ${JSON.stringify(t.expected)}, got ${actual}` });
    } catch (e) {
      out.push({ test: t.name, pass: false, error: `${e.name}: ${e.message}` });
    }
  }
  process.stdout.write(JSON.stringify(out));
});
