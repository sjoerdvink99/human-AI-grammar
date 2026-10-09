import { describe, expect, it } from 'vitest';
import { extractGlobals, setGlobalValue } from '../src/globals.ts';
import { addDerived, addRoot, deleteSketch, duplicateSketch, emptyHistory, producerOf } from '../src/history.ts';
import { cleanCode, parseSemanticMap, parseSuggestions, validateSketchCode, parseComparison } from '../server/parse.ts';
import { EXAMPLES } from '../src/examples.ts';

const code = `let speed = 2; // rotation speed
const size = 0.5;
let name = "x";
function setup() {
  let inner = 3;
  createCanvas(400, 400);
}
var count = 10
function draw() { if (true) { let nested = 1; } }
`;

describe('globals (processes 5–7)', () => {
  it('extracts only top-level numeric declarations', () => {
    const g = extractGlobals(code);
    expect(g.map((v) => v.name)).toEqual(['speed', 'size', 'count']);
    expect(g[0]).toMatchObject({ value: 2, isInt: true, comment: 'rotation speed' });
    expect(g[1]).toMatchObject({ value: 0.5, isInt: false });
  });
  it('rewrites a declaration value in place', () => {
    const out = setGlobalValue(code, 'size', 0.25);
    expect(out).toContain('const size = 0.25;');
    expect(setGlobalValue(code, 'speed', 4.6)).toContain('let speed = 5; // rotation speed');
    expect(setGlobalValue(code, 'inner', 9)).toBe(code);
  });
  it('ignores braces in strings and comments', () => {
    const c = `let a = "{"; // {\n/* { */\nlet b = 1;\n`;
    expect(extractGlobals(c).map((v) => v.name)).toEqual(['b']);
  });
  it('finds globals in all examples', () => {
    for (const ex of EXAMPLES) expect(extractGlobals(ex.code).length).toBeGreaterThan(1);
  });
});

describe('history graph (processes 1, 2, 8, 15)', () => {
  it('adds derived sketches and reconnects children on delete', () => {
    let h = emptyHistory();
    const a = addRoot(h, 'A', 'a');
    h = a.history;
    const b = addDerived(h, { kind: 'modify', sourceIds: [a.id], title: 'b', prompt: 'p' });
    h = b.history;
    const c = addDerived(h, { kind: 'modify', sourceIds: [b.resultId], title: 'c', prompt: 'q' });
    h = c.history;
    expect(h.sketches[b.resultId].status).toBe('generating');
    h = deleteSketch(h, b.resultId);
    expect(h.sketches[b.resultId]).toBeUndefined();
    expect(producerOf(h, c.resultId)?.sourceIds).toEqual([a.id]);
    expect(Object.keys(h.operators)).toHaveLength(1);
  });
  it('deleting a root turns its children into roots', () => {
    let h = emptyHistory();
    const a = addRoot(h, 'A', 'a');
    const b = addDerived(a.history, { kind: 'modify', sourceIds: [a.id], title: 'b' });
    h = deleteSketch(b.history, a.id);
    expect(producerOf(h, b.resultId)).toBeUndefined();
  });
  it('merge child keeps remaining parent when one parent is deleted', () => {
    const a = addRoot(emptyHistory(), 'A', 'a');
    const b = addRoot(a.history, 'B', 'b');
    const m = addDerived(b.history, { kind: 'merge', sourceIds: [a.id, b.id], title: 'm' });
    const h = deleteSketch(m.history, a.id);
    expect(producerOf(h, m.resultId)?.sourceIds).toEqual([b.id]);
  });
  it('duplicate is unconnected, branch is connected', () => {
    const a = addRoot(emptyHistory(), 'CODE', 'a');
    const d = duplicateSketch(a.history, a.id, 'duplicate');
    expect(producerOf(d.history, d.id)).toBeUndefined();
    expect(d.history.sketches[d.id].code).toBe('CODE');
    const br = duplicateSketch(a.history, a.id, 'branch');
    expect(producerOf(br.history, br.id)?.sourceIds).toEqual([a.id]);
    expect(br.history.sketches[a.id].code).toBe('CODE');
  });
});

describe('generative output validation', () => {
  it('strips fences and validates sketches', () => {
    const c = cleanCode('Here:\n```javascript\nfunction setup(){}\n```\nthanks');
    expect(c).toBe('function setup(){}\n');
    expect(validateSketchCode(c)).toBeNull();
    expect(validateSketchCode('function draw(){}')).toMatch(/setup/);
    expect(validateSketchCode('function setup( {')).toMatch(/Syntax/);
  });
  it('parses suggestions, capped at three', () => {
    expect(parseSuggestions('```json\n["a","b","c","d"]\n```')).toEqual(['a', 'b', 'c']);
    expect(parseSuggestions('["Make the circles glow", " spin"]', 'make the circles')).toEqual([' glow', ' spin']);
  });
  it('validates semantic maps', () => {
    const m = parseSemanticMap(
      'ok {"mappings":[{"phrase":"glowing","variable":"glow","min":5,"max":1,"value":9,"description":"d"},{"phrase":"x","variable":"bad name","min":0,"max":1}]}',
    );
    expect(m).toEqual([{ phrase: 'glowing', variable: 'glow', min: 1, max: 5, value: 5, description: 'd' }]);
    expect(() => parseSemanticMap('{"mappings":[]}')).toThrow();
  });
  it('parses comparisons', () => {
    expect(parseComparison('{"semantic":"s","visual":"v","code":"c"}')).toEqual({ semantic: 's', visual: 'v', code: 'c' });
  });
});
