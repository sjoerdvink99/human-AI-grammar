import { describe, expect, it, vi } from 'vitest';
import { trackMotions } from './tracker';
import { assignGestures } from './gestures';
import { composeScene, selectUndefinedUtterances, applySpeechLabels } from './compose';
import { toExecutionTrace, composeProgram } from './synthesis';
import { compileProgram } from './compiler';
import { RobotRuntime } from './runtime';
import type { FigurineSample, Layout, SceneRecording, SpeechLabel } from '../types';
import { transcribeUtterances } from './speech';

const layout: Layout = {
  width: 800,
  height: 500,
  start: { human: { x: 50, y: 250 }, robot: { x: 600, y: 250 } },
  regions: [
    { id: 'a', name: 'door', x: 0, y: 200, w: 100, h: 100, color: '#fff' },
    { id: 'b', name: 'desk', x: 300, y: 200, w: 150, h: 100, color: '#fff' },
  ],
};

function scene(name: string, rows: SceneRecording['rows'], labels: [string, SpeechLabel, string][] = []): SceneRecording {
  return {
    id: name,
    name,
    createdAt: 0,
    durationMs: 1000,
    rows,
    transcripts: labels.map(([id, , text], i) => ({ utteranceId: id, speaker: 'human', t: i, text })),
    speechLabels: labels.map(([id, label]) => ({ utteranceId: id, label })),
    utterances: [],
  };
}

describe('tool_2 extract', () => {
  it('segments grabs and resolves regions', () => {
    const s: FigurineSample[] = [0, 1, 2, 3, 4, 5].map((i) => ({ figurine: 'human', t: i * 10, x: 50 + i * 60, y: 250, down: true }));
    s.push({ figurine: 'human', t: 100, x: 350, y: 250, down: false });
    s.push({ figurine: 'robot', t: 120, x: 600, y: 250, down: true }, { figurine: 'robot', t: 130, x: 603, y: 250, down: true });
    const m = trackMotions(s, layout);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ figurine: 'human', from: 'door', to: 'desk' });
  });
});

describe('tool_1 assign gestures', () => {
  it('maps directions and shakes', () => {
    const sig = [
      { t: 0, x: 0, y: 0.9 },
      { t: 50, x: 0, y: 0.9 },
      { t: 1000, x: -0.9, y: 0 },
      { t: 1050, x: 0.9, y: 0 },
      { t: 1100, x: -0.9, y: 0 },
      { t: 2000, x: 0.9, y: 0 },
    ];
    expect(assignGestures(sig).map((g) => g.gesture)).toEqual(['nod', 'wave', 'point_right']);
  });
});

describe('tool_3 translate', () => {
  it('normalizes recognized text', () => {
    expect(transcribeUtterances([{ id: 'u', speaker: 'robot', tStart: 3, tEnd: 4, recognized: '  hello   there ' }])[0].text).toBe(
      'Hello there',
    );
  });
});

describe('process 2/3 compose, select, modify', () => {
  it('composes, finds undefined and applies labels', () => {
    const rec = composeScene({
      name: 's',
      durationMs: 10,
      trackedMotions: [{ id: 'm', figurine: 'human', tStart: 5, tEnd: 6, from: 'door', to: 'desk', path: [] }],
      gestureLabels: [{ id: 'g', t: 8, tEnd: 9, gesture: 'wave' }],
      transcripts: [{ utteranceId: 'u1', speaker: 'human', t: 1, text: 'blorp' }],
      speechLabels: [{ utteranceId: 'u1', label: 'undefined' }],
      utterances: [],
    });
    expect(rec.rows.map((r) => r.kind)).toEqual(['say', 'move', 'gesture']);
    const und = selectUndefinedUtterances([rec]);
    expect(und).toHaveLength(1);
    const [rec2] = applySpeechLabels([rec], { u1: 'greeting' });
    expect(rec2.rows[0].value).toBe('greeting');
    expect(selectUndefinedUtterances([rec2])).toHaveLength(0);
  });
});

describe('process 4/5 synthesis, compile, execute', () => {
  const s1 = scene('a', [
    { t: 0, actor: 'human', kind: 'move', value: 'desk' },
    { t: 1, actor: 'robot', kind: 'say', value: 'greeting', text: 'Hi!' },
    { t: 2, actor: 'human', kind: 'say', value: 'question', text: 'Where is it?' },
    { t: 3, actor: 'robot', kind: 'gesture', value: 'point_left' },
  ]);
  const s2 = scene('b', [
    { t: 0, actor: 'human', kind: 'move', value: 'desk' },
    { t: 1, actor: 'robot', kind: 'say', value: 'greeting', text: 'Hello' },
    { t: 2, actor: 'human', kind: 'say', value: 'farewell', text: 'Bye' },
  ]);
  it('builds a branching program', () => {
    const traces = [s1, s2].map((r) => toExecutionTrace(r));
    expect(traces[0].source).toContain('robot.say(greeting)');
    const g = composeProgram(traces);
    const root = g.nodes.find((n) => n.initial)!;
    const e0 = g.edges.filter((e) => e.from === root.id);
    expect(e0).toHaveLength(1);
    expect(e0[0].support).toBe(2);
    const greet = g.edges.find((e) => e.key === 'robot.say(greeting)')!;
    expect(greet.examples).toEqual(['Hi!', 'Hello']);
    expect(g.edges.filter((e) => e.from === greet.to)).toHaveLength(2);
    const c = compileProgram(g);
    expect(c.source).toContain('on human.say(farewell)');
  });
  it('executes with human events', async () => {
    const c = compileProgram(composeProgram([s1, s2].map((r) => toExecutionTrace(r))));
    const said: string[] = [];
    const hooks = {
      move: vi.fn(async () => {}),
      gesture: vi.fn(async () => {}),
      say: vi.fn(async (_l: string, t: string) => void said.push(t)),
      onState: vi.fn(),
      onLog: vi.fn(),
    };
    const rt = new RobotRuntime(c, hooks, 10);
    await rt.start();
    expect(rt.waitingFor()).toEqual(['human.move(desk)']);
    await rt.humanEvent('human.move(desk)');
    expect(said).toEqual(['Hi!']);
    await rt.humanEvent('human.say(question)');
    expect(hooks.gesture).toHaveBeenCalledWith('point_left');
    expect(rt.running).toBe(false);
  });
});
