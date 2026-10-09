import { describe, expect, it } from 'vitest';
import { matchFunctionDocs } from './cdocs.ts';
import { parseJsonLoose } from './model.ts';
import {
  annotateBuggyCode, appendTurn, assignLabels, composeThread, diffLines, extractAnnotated,
  extractKeywords, extractNumberedExplanations, normalizeCode, selectSuggestions,
} from './tools.ts';

describe('tool_1 extract (pseudocode)', () => {
  it('splits text and explanations', () => {
    const r = extractAnnotated('```\nset total to 0  #> start the sum at zero\nfor each number\n```');
    expect(r.text).toBe('set total to 0\nfor each number');
    expect(r.explanations[0].explanation).toBe('start the sum at zero');
    expect(r.explanations[1].explanation).toBe('');
  });
});

describe('tool_1 extract (numbered code)', () => {
  it('keys explanations by line number and keeps original text', () => {
    const code = 'int x = 0;\nx++;';
    const r = extractNumberedExplanations(code, '1 | int x = 0;  //#> declares x\n2 | x++ ;  //#> increments');
    expect(r).toEqual([
      { line: 0, text: 'int x = 0;', explanation: 'declares x' },
      { line: 1, text: 'x++;', explanation: 'increments' },
    ]);
  });
});

describe('tool_1 modify / tool_2 match / tool_1 assign', () => {
  const buggy = normalizeCode('int main() {\r\n\tint s = 0\r\n\tfor (int i = 0; i <= n; i++)\n\t\ts += a[i];\n\treturn s;\n}\n');
  const fixed = normalizeCode('int main() {\n\tint s = 0;\n\tfor (int i = 0; i < n; i++)\n\t\ts += a[i];\n\tprintf("%d", s);\n\treturn s;\n}');
  it('normalizes', () => expect(buggy.includes('\t') || buggy.includes('\r')).toBe(false));
  it('labels modified and missing lines', () => {
    const labels = assignLabels(buggy, fixed, diffLines(buggy, fixed));
    expect(labels).toEqual(['unchanged', 'modified', 'modified', 'missing_after', 'unchanged', 'unchanged']);
    const annotated = annotateBuggyCode(buggy, labels);
    expect(annotated).toContain('//@modified');
    expect(annotated).toContain('//@missing_after');
  });
  it('labels removed lines', () => {
    const labels = assignLabels('a;\nb;\nc;', 'a;\nc;', diffLines('a;\nb;\nc;', 'a;\nc;'));
    expect(labels).toEqual(['unchanged', 'removed', 'unchanged']);
  });
});

describe('v1 tools', () => {
  it('extracts keywords', () => {
    const r = extractKeywords('Use [[malloc]] and then [[free]]; [[Malloc]] again.');
    expect(r.answer).toBe('Use malloc and then free; Malloc again.');
    expect(r.keywords).toEqual(['malloc', 'free']);
  });
  it('drops suggestions that leak fixed code', () => {
    const s = selectSuggestions('for (int i = 0; i < n; i++)', ['Check the loop bound.', 'Write for (int i = 0; i < n; i++)', '```c\nx\n```']);
    expect(s).toEqual(['Check the loop bound.']);
  });
});

describe('threads, docs, json', () => {
  it('loops vs bumps version', () => {
    const t = composeThread('v2', 'q', 'a');
    expect(appendTurn(t, { question: 'f', answer: 'b', kind: 'followup' }, false).version).toBe(1);
    expect(appendTurn(t, { question: 'f', answer: 'b', kind: 'suggested_followup' }, true).version).toBe(2);
  });
  it('matches docs', () => expect(matchFunctionDocs(['malloc', 'free()', 'nope', 'malloc']).map((d) => d.name)).toEqual(['malloc', 'free']));
  it('parses fenced json', () => expect(parseJsonLoose('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 }));
});
