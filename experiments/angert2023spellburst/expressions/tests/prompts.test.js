import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCodeBlock, extractJson, validateSketch, validateSemanticMap, parseSemanticBlock } from '../server/prompts.js';

test('extractCodeBlock takes the fenced code', () => {
  assert.equal(extractCodeBlock('Here:\n```javascript\nfunction setup(){}\n```\nbye'), 'function setup(){}');
  assert.equal(extractCodeBlock('function draw(){}'), 'function draw(){}');
});

test('validateSketch rejects missing setup/draw, imports and syntax errors', () => {
  assert.throws(() => validateSketch('let x = 1; console.log(x); // nothing'), /setup/);
  assert.throws(() => validateSketch("import x from 'y';\nfunction setup(){}"), /import/);
  assert.throws(() => validateSketch('function setup( { createCanvas(1,1) }'), /syntax/);
  assert.ok(validateSketch('function setup(){ createCanvas(100,100); }'));
});

test('extractJson finds arrays and objects in prose', () => {
  assert.deepEqual(extractJson('Sure! ["a", "b"] done'), ['a', 'b']);
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});

test('validateSemanticMap enforces 2-5 identifier dimensions with min < max', () => {
  assert.throws(() => validateSemanticMap([{ name: 'a' }]), /2 to 5/);
  assert.throws(() => validateSemanticMap([{ name: 'a b' }, { name: 'c' }]), /identifier/);
  assert.throws(() => validateSemanticMap([{ name: 'a', min: 1, max: 0 }, { name: 'c' }]), /min < max/);
  const m = validateSemanticMap([{ name: 'warmth', default: 5 }, { name: 'density', min: 0, max: 10 }]);
  assert.equal(m[0].default, 1); // clamped into 0..1
  assert.equal(m[1].default, 5);
});

test('parseSemanticBlock reads the SEMANTIC object', () => {
  const code = '// @semantic-begin\nconst SEMANTIC = {"warmth":0.3,"density":0.8};\n// @semantic-end\nfunction setup(){}';
  assert.deepEqual(parseSemanticBlock(code), { warmth: 0.3, density: 0.8 });
  assert.equal(parseSemanticBlock('function setup(){}'), null);
});
