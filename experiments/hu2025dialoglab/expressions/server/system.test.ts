// End-to-end walk through every process with a deterministic mock model (MOCK_MODEL=1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOCK_MODEL = '1';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'systemx-'));

const { exampleDraft } = await import('../src/draft.ts');
const { composeConversationDesign, composeConversationPrompts, validateDraft, CompileError } = await import('./compile.ts');
const rt = await import('./runtime.ts');
const { selectInterventionType, DEFAULT_RULES } = await import('./rules.ts');
const { extractEvents, computeMetrics, answerAnalysisQuestion, balance } = await import('./analytics.ts');
const { saveDesign } = await import('./store.ts');

const design = composeConversationDesign(exampleDraft(), 'design_test');
saveDesign(design);

test('process 1: tool_1 composes prompts and design; incomplete drafts are rejected', () => {
  const prompts = composeConversationPrompts(exampleDraft());
  assert.equal(prompts.length, 2);
  assert.match(prompts[0].prompt, /TOPIC: Should the town centre/);
  assert.match(prompts[0].prompt, /Maya \(facilitator\)/);
  assert.equal(design.snippets[0].agentIds.length, 2);
  assert.equal(design.snippets[1].agentIds.length, 3);
  const bad = { ...exampleDraft(), partySettings: [] };
  assert.ok(validateDraft(bad).length > 0);
  assert.throws(() => composeConversationDesign(bad, 'x'), CompileError);
});

test('process 2: agent turns loop, rotate speakers and advance the snippet flow', async () => {
  const run = rt.startRun(design, 'live');
  const first = await rt.generateAgentTurn(design, run);
  assert.equal(first.speakerId, 'av_maya');
  const second = await rt.generateAgentTurn(design, run);
  assert.equal(second.speakerId, 'av_theo');
  for (let i = 0; i < 4; i++) await rt.generateAgentTurn(design, run);
  assert.equal(run.currentNodeId, 'n2', 'moved to second snippet after its turn budget');
  for (let i = 0; i < 6; i++) await rt.generateAgentTurn(design, run);
  assert.equal(run.status, 'ended');
});

test('process 3: human message is composed into the transcript', () => {
  const run = rt.startRun(design, 'live');
  const t = rt.composeIntoTranscript(design, run, { speakerId: 'human', speakerName: 'Guest', text: 'Hello Theo', kind: 'human' });
  assert.equal(run.transcript.at(-1)!.id, t.id);
  assert.equal(rt.nextSpeaker(design, run), 'av_theo', 'mention_first picks the addressed agent');
});

test('process 4: intervention candidates, impromptu context and replies', async () => {
  const run = rt.startRun(design, 'live');
  const cands = await rt.generateCandidateMessages(design, run, 'redirect', 'av_theo');
  assert.equal(cands.length, 3);
  run.impromptu = rt.composeImpromptuContext('redirect', cands[1], 'av_theo', 2);
  const p = rt.composeImpromptuPrompt(design, run, run.impromptu);
  assert.match(p.prompt, /Mock candidate B/);
  const t1 = await rt.generateAgentTurn(design, run, 'av_theo');
  assert.equal(t1.kind, 'impromptu');
  assert.equal(run.impromptu?.turnsLeft, 1);
  await rt.generateAgentTurn(design, run); // maya, normal
  const t3 = await rt.generateAgentTurn(design, run); // theo, still steered
  assert.equal(t3.kind, 'impromptu');
  assert.equal(run.impromptu, null);
});

test('process 5: rule engine selects intervention types; autonomous tick appends a message', async () => {
  const run = rt.startRun(design, 'live');
  run.autonomyRules = { ...DEFAULT_RULES, enabled: true, silenceSec: 1 };
  await rt.generateAgentTurn(design, run);
  run.lastHumanTs = Date.now() - 5000;
  const out = await rt.runAutonomousTick(design, run);
  assert.equal(out.decision.type, 'invite_human');
  assert.equal(out.turn?.kind, 'autonomous');
  const none = selectInterventionType({ ...DEFAULT_RULES, enabled: false }, run.transcript, { now: Date.now(), lastHumanTs: 0, lastAutonomousTurnIndex: -1, agentIds: [] });
  assert.equal(none.type, 'none');
  const mk = (speakerId: string) => ({ id: speakerId + Math.random(), speakerId, speakerName: speakerId, text: 'x', kind: 'agent' as const, snippetId: 'n1', ts: 0 });
  const dom = selectInterventionType({ ...DEFAULT_RULES, enabled: true, silenceSec: 0, window: 4 }, ['a', 'a', 'a', 'b'].map(mk), {
    now: 0, lastHumanTs: 0, lastAutonomousTurnIndex: -1, agentIds: ['a', 'b'],
  });
  assert.equal(dom.type, 'balance');
  assert.equal(dom.targetAgentId, 'b');
});

test('processes 6 + 7: events, metrics and model answer', async () => {
  const run = rt.startRun(design, 'live');
  await rt.generateAgentTurn(design, run);
  rt.composeIntoTranscript(design, run, { speakerId: 'human', speakerName: 'Guest', text: 'I am not sure yet', kind: 'human' });
  const events = extractEvents(run);
  assert.equal(events.length, 2);
  const m = computeMetrics([run], events);
  assert.equal(m.totalTurns, 2);
  assert.ok(m.humanWordShare > 0);
  assert.equal(balance([2, 2, 2]), 1);
  const a = await answerAnalysisQuestion([run], m, 'Who spoke most?');
  assert.ok(a.length > 0);
});

test('process 8: test execution produces a transcript and review metrics', async () => {
  const run = rt.startRun(design, 'test');
  await rt.executeTestRun(design, run);
  assert.equal(run.status, 'ended');
  const m = computeMetrics([run], extractEvents(run));
  assert.ok(m.totalTurns >= 2);
});

test('validation of generative output', () => {
  assert.equal(rt.cleanMessage('Maya: "Hello there!"', 'Maya'), 'Hello there!');
  assert.equal(rt.cleanMessage('*smiles* Hi', 'Maya'), 'Hi');
  assert.throws(() => rt.cleanMessage('   ', 'Maya'));
});
