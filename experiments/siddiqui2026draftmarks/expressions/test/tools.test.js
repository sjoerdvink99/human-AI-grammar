import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tool1Extract,
  tool2Select,
  tool2AssignEncoding,
  tool2Compose,
  tool2Modify,
  validateFeedbackLabels,
  ENCODING_LABELS,
} from '../server/tools.js';

// "Intro. " (human) + "AI sentence one." (O1 verbatim) + " Mine. " (human) + "AI two edited" (O2 revised)
const draft = 'Intro. AI sentence one. Mine. AI two edited';
const origins = [[7, 'h'], [16, 'O1'], [7, 'h'], [14, 'O2']];
const doc = {
  draft,
  origins,
  prompts: [{ id: 'P1', text: 'write one sentence' }, { id: 'P2', text: 'write another' }, { id: 'P3', text: 'unused' }],
  outputs: [
    { id: 'O1', promptId: 'P1', text: 'AI sentence one.' },
    { id: 'O2', promptId: 'P2', text: 'AI two original' },
    { id: 'O3', promptId: 'P3', text: 'never inserted' },
  ],
};

test('tool_1 extract builds a provenance graph', () => {
  const h = tool1Extract(doc);
  const segs = h.nodes.filter((n) => n.type === 'segment');
  assert.equal(segs.length, 4);
  assert.deepEqual(segs.map((s) => s.kind), ['human', 'ai', 'human', 'ai']);
  const o1 = h.nodes.find((n) => n.id === 'O1' && n.type === 'output');
  const o2 = h.nodes.find((n) => n.id === 'O2' && n.type === 'output');
  const o3 = h.nodes.find((n) => n.id === 'O3' && n.type === 'output');
  assert.equal(o1.revised, false);
  assert.equal(o2.revised, true);
  assert.equal(o3.used, false);
  assert.ok(h.edges.some((e) => e.from === 'P1' && e.to === 'O1' && e.type === 'generated'));
});

test('tool_2 select filters by role', () => {
  const h = tool1Extract(doc);
  const inst = tool2Select(h, 'instructor');
  assert.equal(inst.traces.length, 2);
  assert.ok(inst.traces.every((t) => t.promptText));
  assert.equal(inst.traces.find((t) => t.outputId === 'O2').originalText, 'AI two original');
  const general = tool2Select(h, 'general_reader');
  assert.ok(general.traces.every((t) => !t.promptText && !t.originalText));
  assert.ok(!general.nodes.some((n) => n.type === 'prompt'));
  assert.throws(() => tool2Select(h, 'nobody'));
});

test('feedback label validation rejects values outside the fixed set', () => {
  const traces = [{ id: 'T_O1' }, { id: 'T_O2' }];
  const { missing } = validateFeedbackLabels({ labels: [{ traceId: 'T_O1', label: 'routine' }, { traceId: 'T_O2', label: 'bogus' }] }, traces);
  assert.deepEqual(missing, ['T_O2']);
});

test('tool_2 assign, compose and modify', () => {
  const h = tool1Extract(doc);
  const rt = tool2Select(h, 'instructor');
  const enc = tool2AssignEncoding(rt.traces, [
    { traceId: 'T_O1', label: 'review_closely' },
    { traceId: 'T_O2', label: 'routine' },
  ]);
  assert.deepEqual(enc.map((e) => e.encoding), ['strong-solid', 'subtle-dashed']);
  assert.ok(enc.every((e) => ENCODING_LABELS.includes(e.encoding)));

  const schema = tool2Compose(draft, rt, enc);
  assert.equal(schema.segments.map((s) => s.end - s.start).reduce((a, b) => a + b), draft.length);
  assert.equal(schema.marks.filter((m) => m.type === 'prompt').length, 2);
  assert.equal(schema.marks.filter((m) => m.type === 'revision').length, 1);

  const s2 = tool2Modify(schema, { start: 0, end: 6 }, 'I wrote this intro myself');
  assert.equal(s2.annotations.length, 1);
  assert.equal(s2.annotations[0].quote, 'Intro.');
  assert.ok(s2.edges.some((e) => e.type === 'annotates'));
  assert.equal(schema.annotations.length, 0, 'process_schema_1 is kept unchanged');
  assert.throws(() => tool2Modify(schema, { start: 3, end: 3 }, 'x'));
});
