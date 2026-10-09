#!/usr/bin/env node
// Stand-in for the claude CLI in tests: answers with a fixed JSON envelope.
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const ids = [...input.matchAll(/^(\w+): /gm)].map((m) => m[1]);
  const result = 'Here you go:\n```json\n' + JSON.stringify({ axes: ['a', 'b', 'c', 'd', 'e', 'f'], vectors: Object.fromEntries(ids.map((id) => [id, [0.1, 0.2, 0.3, 0.4, 0.5, 2]])) }) + '\n```';
  // Fail loudly if the wrapper forgot to strip CLAUDECODE.
  process.stdout.write(JSON.stringify({ type: 'result', is_error: !!process.env.CLAUDECODE, result: process.env.CLAUDECODE ? 'CLAUDECODE leaked' : result }));
});
