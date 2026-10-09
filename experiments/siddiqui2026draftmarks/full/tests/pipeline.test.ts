import { describe, expect, it } from 'vitest';
import { buildDemoDoc } from '../server/demoDoc';
import { changedShare, readEditorState } from '../server/tool1_history';
import { assignEncodings, composeSchema, modifySchemaWithRationale, selectRelevantTraces } from '../server/tool2_traces';
import { parseLabels } from '../server/model2_feedback';

describe('tool_1 extract', () => {
  it('finds AI passages with offsets in the Lexical state', () => {
    const doc = buildDemoDoc();
    const { paragraphs, passages } = readEditorState(doc.editorState);
    expect(paragraphs).toHaveLength(3);
    expect(passages.map((p) => p.interactionId)).toEqual(['i1', 'i3']);
    expect(paragraphs[0].slice(passages[0].start, passages[0].end)).toBe(passages[0].text);
  });
  it('builds a history graph with prompt, outputs and passages', () => {
    const h = buildDemoDoc().history!;
    expect(h.nodes.find((n) => n.id === 'passage:i3')?.changed).toBeGreaterThan(0);
    expect(h.nodes.find((n) => n.id === 'passage:i1')?.changed).toBe(0);
    expect(h.edges.some((e) => e.kind === 'regenerated')).toBe(true);
  });
  it('measures changed share', () => {
    expect(changedShare('a b c d', 'a b c d')).toBe(0);
    expect(changedShare('a b c d', 'w x y z')).toBe(1);
  });
});

describe('tool_2 per reader role', () => {
  const doc = buildDemoDoc();
  const h = doc.history!;
  it('teacher sees discarded suggestions as residual glue anchored in the text', () => {
    const traces = selectRelevantTraces(h, doc, 'teacher');
    expect(traces).toHaveLength(3);
    const marks = assignEncodings(traces, 'teacher');
    expect(marks.find((m) => m.traceId === 'i1' && m.type === 'masking_tape')?.layers).toBe(2);
    expect(marks.some((m) => m.traceId === 'i3' && m.type === 'smudge')).toBe(true);
    expect(marks.some((m) => m.traceId === 'i2' && m.type === 'residual_glue')).toBe(true);
    const schema = composeSchema(doc, h, 'teacher', traces, marks, {});
    expect(schema.paragraphs[1].anchors).toEqual([{ offset: 'Many residents lack access to fresh produce.'.length, traceId: 'i2' }]);
  });
  it('general reader sees only single-layer tape and crumbs', () => {
    const traces = selectRelevantTraces(h, doc, 'general_reader');
    const marks = assignEncodings(traces, 'general_reader');
    expect(traces.map((t) => t.id)).toEqual(['i1', 'i3']);
    expect(new Set(marks.map((m) => m.type))).toEqual(new Set(['masking_tape', 'eraser_crumbs']));
    expect(marks.every((m) => m.type !== 'masking_tape' || m.layers === 1)).toBe(true);
  });
  it('academic reviewer gets smudges but no glue', () => {
    const marks = assignEncodings(selectRelevantTraces(h, doc, 'academic_reviewer'), 'academic_reviewer');
    expect(marks.some((m) => m.type === 'smudge')).toBe(true);
    expect(marks.some((m) => m.type === 'residual_glue')).toBe(false);
  });
  it('modify attaches a rationale as a new schema version', () => {
    const traces = selectRelevantTraces(h, doc, 'teacher');
    const s1 = composeSchema(doc, h, 'teacher', traces, assignEncodings(traces, 'teacher'), {});
    const s2 = modifySchemaWithRationale(s1, 'i1', 'Because it sets the tone.');
    expect(s2.version).toBe(2);
    expect(s2.traces.i1.rationale).toBe('Because it sets the tone.');
    expect(s1.traces.i1.rationale).toBeUndefined();
  });
});

describe('model_2 output validation', () => {
  it('keeps labels inside the fixed set and ignores unknown ids', () => {
    const out = parseLabels('Here: [{"id":"a","label":"Paraphrase"},{"id":"b","label":"poetry"},{"id":"zz","label":"polish"}]', ['a', 'b']);
    expect(out).toEqual({ a: 'paraphrase', b: 'other' });
  });
});
