// tool_2: the conversation runtime. Executes a conversation_design (processes 2 and 8),
// composes prompts for the model (processes 2, 4, 5) and composes new messages into the transcript.
import type {
  AgentSettings,
  CompiledSnippet,
  ConversationDesign,
  ImpromptuContext,
  InterventionIntent,
  InterventionType,
  Run,
  Turn,
  TurnKind,
} from '../shared/types.ts';
import { INTERVENTION_INTENTS } from '../shared/types.ts';
import { callModel } from './model.ts';
import { DEFAULT_RULES, selectInterventionType, type RuleDecision } from './rules.ts';
import { newId, saveRun } from './store.ts';

const HISTORY_TURNS = 24;
const MAX_MESSAGE_CHARS = 600;

// ---------- helpers ----------
export function snippetOf(design: ConversationDesign, nodeId: string): CompiledSnippet {
  const s = design.snippets.find((x) => x.nodeId === nodeId);
  if (!s) throw new Error(`unknown snippet ${nodeId}`);
  return s;
}
function agentOf(design: ConversationDesign, id: string): AgentSettings {
  const a = design.agents.find((x) => x.avatarId === id);
  if (!a) throw new Error(`unknown agent ${id}`);
  return a;
}
function transcriptText(run: Run, limit = HISTORY_TURNS): string {
  const lines = run.transcript
    .filter((t) => t.kind !== 'system')
    .slice(-limit)
    .map((t) => `${t.speakerName}: ${t.text}`);
  return lines.length ? lines.join('\n') : '(nobody has spoken yet)';
}
/** Validation of generative output: strip speaker prefixes, quotes, stage directions; enforce non-empty and length. */
export function cleanMessage(raw: string, speakerName: string): string {
  let t = raw.trim();
  const prefix = new RegExp(`^\\**${speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\**\\s*:\\s*`, 'i');
  t = t.replace(prefix, '');
  t = t.replace(/^["“](.*)["”]$/s, '$1');
  t = t.replace(/\*[^*]{1,80}\*/g, '').replace(/\([^)]{1,60}\)/g, (m) => (/^\((smiles|laughs|nods|pauses|sighs)/i.test(m) ? '' : m));
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > MAX_MESSAGE_CHARS) t = t.slice(0, MAX_MESSAGE_CHARS).replace(/\s+\S*$/, '') + '…';
  if (!t) throw new Error('model returned an empty message');
  return t;
}

// ---------- tool_2 execute ----------
export function startRun(design: ConversationDesign, mode: Run['mode']): Run {
  const now = Date.now();
  const run: Run = {
    id: newId(mode === 'test' ? 'test' : 'run'),
    designId: design.id,
    designName: design.name,
    designVersion: design.version,
    mode,
    status: 'running',
    startedAt: now,
    currentNodeId: design.startNodeId,
    turnsInSnippet: 0,
    transcript: [],
    impromptu: null,
    autonomyRules: { ...DEFAULT_RULES },
    lastAutonomousTurnIndex: -1,
    lastHumanTs: now,
  };
  pushSystem(run, `Snippet: ${snippetOf(design, run.currentNodeId).title}`);
  saveRun(run);
  return run;
}

function pushSystem(run: Run, text: string) {
  run.transcript.push({ id: newId('t'), speakerId: 'system', speakerName: 'System', text, kind: 'system', snippetId: run.currentNodeId, ts: Date.now() });
}

/** tool_2 compose: add a message to the transcript and advance the snippet flow. */
export function composeIntoTranscript(
  design: ConversationDesign,
  run: Run,
  msg: { speakerId: string; speakerName: string; text: string; kind: TurnKind; meta?: Record<string, string> },
): Turn {
  if (run.status !== 'running') throw new Error('run has ended');
  const turn: Turn = { id: newId('t'), ...msg, snippetId: run.currentNodeId, ts: Date.now() };
  run.transcript.push(turn);
  if (msg.speakerId === 'human') run.lastHumanTs = turn.ts;
  run.turnsInSnippet += 1;
  advanceFlow(design, run, turn);
  saveRun(run);
  return turn;
}

function advanceFlow(design: ConversationDesign, run: Run, last: Turn) {
  const snip = snippetOf(design, run.currentNodeId);
  const text = last.text.toLowerCase();
  const keyed = snip.next.find((e) => e.condition && text.includes(e.condition.toLowerCase()));
  let to: string | undefined = keyed?.to;
  if (!to && run.turnsInSnippet >= snip.maxTurns) {
    const fallback = snip.next.find((e) => !e.condition) ?? snip.next[0];
    if (!fallback) {
      pushSystem(run, 'End of conversation.');
      endRun(run);
      return;
    }
    to = fallback.to;
  }
  if (to) {
    run.currentNodeId = to;
    run.turnsInSnippet = 0;
    run.impromptu = null;
    pushSystem(run, `Snippet: ${snippetOf(design, to).title}${keyed ? ` (triggered by “${keyed.condition}”)` : ''}`);
  }
}

export function endRun(run: Run) {
  run.status = 'ended';
  run.endedAt = Date.now();
  saveRun(run);
}

/** Next agent to speak in the current snippet. */
export function nextSpeaker(design: ConversationDesign, run: Run): string {
  const snip = snippetOf(design, run.currentNodeId);
  const ids = snip.agentIds;
  const spoken = run.transcript.filter((t) => t.kind !== 'system');
  const last = spoken[spoken.length - 1];
  if (snip.turnTaking === 'mention_first' && last) {
    const mentioned = ids.find((id) => id !== last.speakerId && last.text.toLowerCase().includes(agentOf(design, id).name.toLowerCase()));
    if (mentioned) return mentioned;
  }
  // A new snippet is opened by its facilitator (role contains facilitator/host/moderator/lead), else its first agent.
  if (run.turnsInSnippet === 0) return ids.find((id) => /facilitat|host|moderat|lead/i.test(agentOf(design, id).role)) ?? ids[0];
  const lastAgent = [...spoken].reverse().find((t) => ids.includes(t.speakerId));
  if (!lastAgent) return ids[0];
  return ids[(ids.indexOf(lastAgent.speakerId) + 1) % ids.length];
}

function agentSystem(design: ConversationDesign, run: Run, agent: AgentSettings): string {
  const snip = snippetOf(design, run.currentNodeId);
  return [
    `You are ${agent.name}, an embodied virtual character taking part in a spoken, multi-party conversation with other characters and a human (${design.humanName}).`,
    `Your role: ${agent.role || 'participant'}. Your persona: ${agent.persona}`,
    agent.speakingStyle ? `Your speaking style: ${agent.speakingStyle}.` : '',
    '',
    'CONVERSATION DESIGN FOR THIS PART:',
    snip.prompt,
    '',
    'Rules: reply with ONLY the words you say out loud — one to three short sentences, natural spoken language.',
    'No name prefix, no quotation marks, no stage directions, no emojis. Stay in character. You may address others by name.',
  ]
    .filter((l) => l !== null)
    .join('\n');
}

// ---------- Process 2: tool_2 compose turn_prompt -> model generate -> agent_message ----------
export function composeTurnPrompt(design: ConversationDesign, run: Run, agentId: string): { system: string; prompt: string } {
  const agent = agentOf(design, agentId);
  const snip = snippetOf(design, run.currentNodeId);
  return {
    system: agentSystem(design, run, agent),
    prompt: [
      `Transcript so far:\n${transcriptText(run)}`,
      '',
      `This part of the conversation has used ${run.turnsInSnippet} of ${snip.maxTurns} turns.`,
      run.turnsInSnippet === 0 ? 'You speak first in this part: open it in line with the OPENING and SNIPPET GOAL.' : '',
      `Now say your next line as ${agent.name}.`,
    ].join('\n'),
  };
}

// ---------- Process 4 ----------
const INTENT_TEXT: Record<InterventionIntent, string> = {
  redirect: 'steer the conversation back to the topic and goal',
  encourage_human: `draw the human participant into the conversation`,
  clarify: 'clarify something that was unclear or ambiguous in the last turns',
  deepen: 'go deeper into the point currently being discussed',
  summarize: 'summarise what has been said so far',
  wrap_up: 'bring the current part of the conversation to a close',
};

/** tool_2 compose: intervention_intent -> intervention_prompt */
export function composeInterventionPrompt(design: ConversationDesign, run: Run, intent: InterventionIntent, agentId: string) {
  const agent = agentOf(design, agentId);
  const snip = snippetOf(design, run.currentNodeId);
  return {
    system:
      'You help a human operator steer a live multi-party conversation between virtual characters and a human. ' +
      'You propose short lines that one character could say next to achieve the operator\'s intent.',
    prompt: [
      'CONVERSATION DESIGN FOR THIS PART:',
      snip.prompt,
      '',
      `Transcript so far:\n${transcriptText(run)}`,
      '',
      `Operator intent: ${INTENT_TEXT[intent]} (${intent}).`,
      `Speaker: ${agent.name} (${agent.role}). Persona: ${agent.persona}`,
      `The human participant is called ${design.humanName}.`,
      'Propose exactly 3 clearly different candidate lines for this speaker, each one or two spoken sentences, without name prefixes or stage directions.',
    ].join('\n'),
    schema: {
      type: 'object',
      properties: { candidates: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 } },
      required: ['candidates'],
    },
  };
}

export async function generateCandidateMessages(design: ConversationDesign, run: Run, intent: InterventionIntent, agentId: string) {
  if (!INTERVENTION_INTENTS.includes(intent)) throw new Error(`unknown intent ${intent}`);
  const p = composeInterventionPrompt(design, run, intent, agentId);
  const out = await callModel<{ candidates: string[] }>({ ...p, label: 'candidate_messages' });
  const agent = agentOf(design, agentId);
  const candidates = (out.candidates ?? [])
    .map((c) => {
      try {
        return cleanMessage(String(c), agent.name);
      } catch {
        return '';
      }
    })
    .filter(Boolean)
    .slice(0, 3);
  if (candidates.length === 0) throw new Error('model returned no usable candidates');
  return candidates;
}

/** tool_2 compose: chosen_message -> impromptu_context */
export function composeImpromptuContext(intent: InterventionIntent, chosenMessage: string, agentId: string, turns: number): ImpromptuContext {
  return { intent, chosenMessage: chosenMessage.trim(), agentId, turnsLeft: Math.max(1, Math.min(5, Math.round(turns))) };
}

/** tool_2 compose: impromptu_context -> impromptu_prompt */
export function composeImpromptuPrompt(design: ConversationDesign, run: Run, ctx: ImpromptuContext) {
  const agent = agentOf(design, ctx.agentId);
  const base = composeTurnPrompt(design, run, ctx.agentId);
  return {
    system: base.system,
    prompt: [
      `Transcript so far:\n${transcriptText(run)}`,
      '',
      `IMPROMPTU DIRECTION from the conversation operator (do not mention the operator): ${INTENT_TEXT[ctx.intent]}.`,
      `The line the operator chose for you is: "${ctx.chosenMessage}"`,
      ctx.turnsLeft > 1 || run.transcript.some((t) => t.kind === 'impromptu' && t.meta?.chosen === ctx.chosenMessage)
        ? 'Continue following this direction, building on what you already said, adapting to anything said since.'
        : 'Say this line now, adapted naturally to the flow of the conversation (you may rephrase slightly).',
      `Now say your next line as ${agent.name}.`,
    ].join('\n'),
  };
}

/** One agent turn (process 2 loop). Uses the impromptu prompt when an impromptu context is active for that agent (process 4 loop). */
export async function generateAgentTurn(design: ConversationDesign, run: Run, forceAgentId?: string): Promise<Turn> {
  const agentId = forceAgentId ?? nextSpeaker(design, run);
  const agent = agentOf(design, agentId);
  const ctx = run.impromptu && run.impromptu.agentId === agentId ? run.impromptu : null;
  const p = ctx ? composeImpromptuPrompt(design, run, ctx) : composeTurnPrompt(design, run, agentId);
  const raw = await callModel<string>({ ...p, label: ctx ? 'impromptu_reply' : 'agent_message' });
  const text = cleanMessage(raw, agent.name);
  if (ctx) {
    ctx.turnsLeft -= 1;
    if (ctx.turnsLeft <= 0) run.impromptu = null;
  }
  return composeIntoTranscript(design, run, {
    speakerId: agentId,
    speakerName: agent.name,
    text,
    kind: ctx ? 'impromptu' : 'agent',
    meta: ctx ? { intent: ctx.intent, chosen: ctx.chosenMessage } : undefined,
  });
}

// ---------- Process 5 ----------
const TYPE_TEXT: Record<Exclude<InterventionType, 'none'>, string> = {
  invite_human: `The human has been quiet. Invite them in warmly with a direct, easy-to-answer question addressed to them by name.`,
  balance: 'You have been quiet compared to the others. Contribute your own perspective now, briefly.',
  redirect: 'The conversation has drifted from the topic. Gently bring it back to the topic and goal.',
  wrap_up: 'The conversation has run long. Start wrapping up: summarise briefly and move toward a close.',
};

export function decideAutonomous(design: ConversationDesign, run: Run, now = Date.now()): RuleDecision {
  const snip = snippetOf(design, run.currentNodeId);
  return selectInterventionType(run.autonomyRules, run.transcript, {
    now,
    lastHumanTs: run.lastHumanTs,
    lastAutonomousTurnIndex: run.lastAutonomousTurnIndex,
    agentIds: snip.agentIds,
    wrappedUp: run.transcript.some((t) => t.kind === 'autonomous' && t.meta?.type === 'wrap_up'),
  });
}

/** tool_2 compose: intervention_type -> autonomous_prompt */
export function composeAutonomousPrompt(design: ConversationDesign, run: Run, decision: RuleDecision, agentId: string) {
  const base = composeTurnPrompt(design, run, agentId);
  const agent = agentOf(design, agentId);
  const type = decision.type as Exclude<InterventionType, 'none'>;
  return {
    system: base.system,
    prompt: [
      `Transcript so far:\n${transcriptText(run)}`,
      '',
      `DIRECTION (${type}): ${TYPE_TEXT[type].replace('them by name', `${design.humanName} by name`)}`,
      `Now say your next line as ${agent.name}.`,
    ].join('\n'),
  };
}

export async function runAutonomousTick(design: ConversationDesign, run: Run): Promise<{ decision: RuleDecision; turn?: Turn }> {
  if (run.status !== 'running') return { decision: { type: 'none', reason: 'run ended' } };
  const decision = decideAutonomous(design, run);
  if (decision.type === 'none') return { decision };
  const snip = snippetOf(design, run.currentNodeId);
  const facilitator = snip.agentIds.find((id) => /facilitat|host|moderat|lead/i.test(agentOf(design, id).role));
  const agentId = decision.type === 'balance' && decision.targetAgentId ? decision.targetAgentId : facilitator ?? nextSpeaker(design, run);
  const p = composeAutonomousPrompt(design, run, decision, agentId);
  const agent = agentOf(design, agentId);
  const text = cleanMessage(await callModel<string>({ ...p, label: 'autonomous_message' }), agent.name);
  if (run.status !== 'running') return { decision };
  const turn = composeIntoTranscript(design, run, {
    speakerId: agentId,
    speakerName: agent.name,
    text,
    kind: 'autonomous',
    meta: { type: decision.type, reason: decision.reason },
  });
  run.lastAutonomousTurnIndex = run.transcript.filter((t) => t.kind !== 'system').length;
  if (decision.type === 'invite_human') run.lastHumanTs = Date.now(); // restart the silence timer
  saveRun(run);
  return { decision, turn };
}

// ---------- Process 8: test execution ----------
export const MAX_TEST_TURNS = Number(process.env.MAX_TEST_TURNS || 12);
export async function executeTestRun(design: ConversationDesign, run: Run, onTurn?: () => void) {
  try {
    let n = 0;
    while (run.status === 'running' && n < MAX_TEST_TURNS) {
      await generateAgentTurn(design, run);
      n += 1;
      onTurn?.();
    }
    if (run.status === 'running') {
      pushSystem(run, `Test stopped after ${MAX_TEST_TURNS} turns.`);
      endRun(run);
    }
  } catch (e) {
    pushSystem(run, `Test run failed: ${(e as Error).message}`);
    endRun(run);
  }
}
