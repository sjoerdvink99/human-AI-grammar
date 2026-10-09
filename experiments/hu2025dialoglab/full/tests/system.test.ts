import { describe, expect, it } from 'vitest';
import { composeConversationDesign, composeConversationPrompts, flowOrder } from '../src/authoring/compose';
import { demoDraft } from '../src/seed';
import { Orchestrator, type ModelPort } from '../src/simulation/orchestrator';
import { analyzeRun, sentiment } from '../src/analytics/analyze';
import { composeAnalysisPrompt } from '../src/analytics/VerifyView';
import { cleanUtterance, parseCandidates } from '../server/operations';
import type { SavedRun } from '../src/types';

const fakeModel = (log: string[] = []): ModelPort => ({
  text: async (op, prompt, name) => {
    log.push(op);
    return `${name} says something about the roadmap ${log.length}?`;
  },
  candidates: async () => ['Option A about pricing', 'Option B about support', 'Option C about timing'],
});
const silent = async () => 500;
const design = () => composeConversationDesign(demoDraft());
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('process 1: tool_1 compose', () => {
  it('orders snippets along the flow and composes one prompt per snippet', () => {
    const d = demoDraft();
    expect(flowOrder(d.flow)).toEqual(['sn1', 'sn2', 'sn3']);
    const prompts = composeConversationPrompts(d);
    expect(prompts).toHaveLength(3);
    expect(prompts[0].prompt).toContain('Meeting room');
    expect(prompts[0].prompt).toContain('Roadmap'.toLowerCase().slice(0, 4));
    expect(prompts[2].prompt).toContain('Hallway');
    const cd = composeConversationDesign(d, 2);
    expect(cd.version).toBe(3);
    expect(cd.order).toHaveLength(3);
  });
});

describe('process 2: simulate group dialogue', () => {
  it('runs all snippets with AI agents only and respects moderator rule', async () => {
    const o = new Orchestrator(design(), fakeModel(), silent, { mode: 'none' });
    await o.start();
    expect(o.status).toBe('finished');
    const spoken = o.transcript.filter((e) => e.kind !== 'system');
    expect(spoken).toHaveLength(3 + 5 + 4);
    expect(spoken.every((e) => e.speakerId !== 'p-fay')).toBe(true);
    // moderator Ada speaks every other turn in the meeting-room segments
    expect(spoken[0].speakerName).toBe('Ada');
    expect(spoken[2].speakerName).toBe('Ada');
    // no one speaks twice in a row
    spoken.slice(1).forEach((e, i) => expect(e.speakerId).not.toBe(spoken[i].speakerId));
  });
});

describe('process 3: real human', () => {
  it('waits for the human participant and inserts their message', async () => {
    const o = new Orchestrator(design(), fakeModel(), silent, { mode: 'real', maxTurns: 6 });
    const done = o.start();
    for (let i = 0; i < 200 && o.status !== 'awaiting_human'; i++) await tick();
    expect(o.status).toBe('awaiting_human');
    o.submitHumanMessage('I hear customers want offline mode.');
    for (let i = 0; i < 200 && o.status === 'awaiting_human'; i++) await tick();
    o.stop();
    await done;
    expect(o.transcript.some((e) => e.kind === 'human' && e.speakerId === 'p-fay')).toBe(true);
  });
});

describe('process 4: human-controlled intervention', () => {
  it('generates candidates, inserts the chosen one, then runs an impromptu phase', async () => {
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const model = fakeModel(log);
    const slowModel: ModelPort = { ...model, text: async (op, p, n) => (log.length === 1 ? (await gate, model.text(op, p, n)) : model.text(op, p, n)) };
    const o = new Orchestrator(design(), slowModel, silent, { mode: 'controlled', impromptuTurns: 2, maxTurns: 4 });
    const done = o.start();
    await tick();
    await o.requestCandidates('question');
    expect(o.status).toBe('awaiting_selection');
    expect(o.candidates).toHaveLength(3);
    const approving = o.approveCandidate(o.candidates[1]);
    release();
    await approving;
    await done;
    const kinds = o.transcript.map((e) => e.kind);
    const i = kinds.indexOf('intervention');
    expect(i).toBeGreaterThan(-1);
    expect(o.transcript[i].text).toBe('Option B about support');
    expect(kinds.slice(i + 1).filter((k) => k === 'impromptu')).toHaveLength(2);
    expect(log.filter((op) => op === 'impromptu_reply')).toHaveLength(2);
  });
});

describe('process 5: autonomous intervention', () => {
  it('interjects every N turns with an allowed type', async () => {
    const o = new Orchestrator(design(), fakeModel(), silent, {
      mode: 'autonomous',
      autonomyRules: { mode: 'fixed', everyNTurns: 3, probability: 0, allowedTypes: ['disagree'] },
    });
    await o.start();
    const auto = o.transcript.filter((e) => e.kind === 'autonomous');
    expect(auto.length).toBe(3); // after turns 3, 6, 9 (the run ends after turn 12)
    expect(auto.every((e) => e.intent === 'disagree' && e.speakerId === 'p-fay')).toBe(true);
  });
});

describe('process 6/7: analytics', () => {
  it('extracts events and computes metrics', async () => {
    const o = new Orchestrator(design(), fakeModel(), silent, { mode: 'none' });
    await o.start();
    const run: SavedRun = {
      id: 'r1', name: 'r1', designId: 'd', designVersion: 1, designTitle: 't', mode: 'none', createdAt: '',
      transcript: o.transcript, participants: [],
    };
    const a = analyzeRun(run);
    expect(a.metrics.turns).toBe(12);
    expect(a.metrics.participationBalance).toBeGreaterThan(0.5);
    expect(a.metrics.eventCounts.question).toBe(12);
    expect(a.metrics.eventCounts.snippet_start).toBe(3);
    expect(composeAnalysisPrompt([a], 'Who talked most?')).toContain('Who talked most?');
  });
  it('scores sentiment', () => {
    expect(sentiment('This is great, I love it')).toBeGreaterThan(0);
    expect(sentiment('That is a terrible risk and a problem')).toBeLessThan(0);
  });
});

describe('model output validation', () => {
  it('cleans utterances', () => {
    expect(cleanUtterance('Ben: "Sure, let\'s do it."', 'Ben')).toBe("Sure, let's do it.");
    expect(cleanUtterance('*laughs* Fine by me.\nAda: Great.', 'Ben')).toBe('Fine by me.');
  });
  it('parses candidates', () => {
    expect(parseCandidates('{"candidates":["a b","c d","e f"]}')).toEqual(['a b', 'c d', 'e f']);
    expect(parseCandidates('1. first one\n2. second one')).toEqual(['first one', 'second one']);
    expect(() => parseCandidates('')).toThrow();
  });
});
