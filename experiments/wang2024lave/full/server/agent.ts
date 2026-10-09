/**
 * Process 3 (Plan Editing Actions) and process 4 (Approve and Execute Planned Actions):
 * a conversational plan-and-execute agent.
 */
import { callModel } from './llm.js';
import { execute, FunctionCall, FunctionName, FunctionResult } from './functions.js';
import { FUNCTION_CALL_SYSTEM, PLANNING_PREAMBLE } from './prompts.js';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, readyVideos, videos } from './store.js';
import { timeline } from './state.js';

export interface PlanAction {
  action: string;
  context: string;
}

export type ActionStatus = 'pending' | 'awaiting' | 'running' | 'done' | 'failed' | 'cancelled';

/** conversation_history_1 entries */
export type ChatMessage =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'revision'; text: string }
  | {
      id: number;
      kind: 'plan';
      goal: string;
      reply: string;
      actions: (PlanAction & { status: ActionStatus; functionCall?: FunctionCall })[];
      status: 'proposed' | 'accepted' | 'superseded' | 'abandoned' | 'completed' | 'cancelled';
    }
  | { id: number; kind: 'result'; planId: number; actionIndex: number; result: FunctionResult }
  | { id: number; kind: 'error'; text: string };

export interface AgentState {
  history: ChatMessage[];
  busy: string | null;
}

const HISTORY_WINDOW = 10;

const AGENT_FILE = path.join(DATA_DIR, 'conversation.json');
const state: AgentState = { history: loadHistory(), busy: null };
let nextId = state.history.reduce((m, x) => Math.max(m, x.id), 0) + 1;

function loadHistory(): ChatMessage[] {
  if (!fs.existsSync(AGENT_FILE)) return [];
  const h = JSON.parse(fs.readFileSync(AGENT_FILE, 'utf8')) as ChatMessage[];
  // Actions interrupted by a restart are marked failed.
  for (const m of h) if (m.kind === 'plan') m.actions.forEach((a) => a.status === 'running' && (a.status = 'failed'));
  return h;
}

function persist() {
  fs.writeFileSync(AGENT_FILE, JSON.stringify(state.history));
}

export const getAgentState = () => state;

function push<T extends Omit<ChatMessage, 'id'>>(m: T) {
  const msg = { ...m, id: nextId++ } as unknown as ChatMessage;
  state.history.push(msg);
  persist();
  return msg;
}

function activePlan() {
  for (let i = state.history.length - 1; i >= 0; i--) {
    const m = state.history[i];
    if (m.kind === 'plan') return m.status === 'proposed' || m.status === 'accepted' ? m : undefined;
  }
  return undefined;
}

/** Plain-text rendering of recent conversation_history_1 for prompts. */
export function historyText(history: ChatMessage[], n = HISTORY_WINDOW) {
  return history
    .slice(-n)
    .map((m) => {
      switch (m.kind) {
        case 'user':
          return `User: ${m.text}`;
        case 'revision':
          return `User (plan revision): ${m.text}`;
        case 'plan':
          return `Assistant plan (${m.status}): goal: ${m.goal}${m.reply ? `; reply: ${m.reply}` : ''}; actions: ${
            m.actions.map((a, i) => `${i + 1}. ${a.action} [${a.status}]`).join(' ') || 'none'
          }`;
        case 'result':
          return `Function ${m.result.fn} result: ${resultSummary(m.result)}`;
        case 'error':
          return `Error: ${m.text}`;
      }
    })
    .join('\n');
}

function resultSummary(r: FunctionResult) {
  switch (r.fn) {
    case 'overview':
      return r.text.slice(0, 600);
    case 'brainstorm':
      return r.ideas.map((i) => `${i.title} (videos ${i.videoIds.join(', ')})`).join('; ');
    case 'retrieve':
      return `query "${r.query}", top: ${r.ranked.slice(0, 5).map((x) => `[${x.id}] ${x.title}`).join('; ')}`;
    case 'storyboard':
      return `${r.narrative} Order: ${r.order.join(', ')}`;
  }
}

function editorContext() {
  const vs = videos();
  const ready = readyVideos();
  const tl = timeline.current.clips.map((c) => c.videoId);
  return `Editor state: ${vs.length} gallery videos (${ready.length} with narrations); timeline video IDs: ${
    tl.length ? tl.join(', ') : 'empty'
  }.`;
}

/* ---------------- Process 3 ---------------- */

const planSchema = {
  type: 'object',
  properties: {
    goal: { type: 'string' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { action: { type: 'string' }, context: { type: 'string' } },
        required: ['action', 'context'],
      },
    },
    reply: { type: 'string' },
  },
  required: ['goal', 'actions', 'reply'],
};

/** tool_1 compose → planning_prompt_1 */
export function composePlanningPrompt(
  history: ChatMessage[],
  input: { editingCommand: string } | { goal: string; actionPlan: PlanAction[]; planRevision: string },
  context = '',
) {
  const parts = [PLANNING_PREAMBLE, '', context, '', 'Recent conversation:', historyText(history) || '(none)', ''];
  if ('editingCommand' in input) parts.push(`Latest user command: ${input.editingCommand}`);
  else
    parts.push(
      `Your previous plan — goal: ${input.goal}`,
      ...input.actionPlan.map((a, i) => `${i + 1}. ${a.action} (context: ${a.context})`),
      `The user asks for this revision: ${input.planRevision}`,
      'Propose a revised plan.',
    );
  return parts.join('\n');
}

async function generatePlan(planningPrompt: string) {
  // model_2 generate~ → editing_goal_1 + action_plan_1
  const res = await callModel<{ goal: string; actions: PlanAction[]; reply: string }>({
    role: 'llm',
    system: 'You plan actions for a video editing assistant. Respond with the requested JSON.',
    prompt: planningPrompt,
    schema: planSchema,
  });
  const actions = (res.actions ?? [])
    .filter((a) => a?.action?.trim())
    .slice(0, 6)
    .map((a) => ({ action: a.action.trim(), context: (a.context ?? '').trim(), status: 'pending' as ActionStatus }));
  push({ kind: 'plan', goal: (res.goal ?? '').trim(), reply: (res.reply ?? '').trim(), actions, status: 'proposed' });
}

function runBusy(label: string, fn: () => Promise<void>) {
  if (state.busy) throw new Error(`The assistant is busy: ${state.busy}`);
  state.busy = label;
  fn()
    .catch((e) => push({ kind: 'error', text: String(e?.message ?? e) }))
    .finally(() => {
      state.busy = null;
      persist();
    });
}

/** human specify → editing_command_1 */
export function command(editingCommand: string) {
  const text = editingCommand.trim();
  if (!text) throw new Error('Empty command');
  const prior = activePlan();
  runBusy('Planning…', async () => {
    if (prior) {
      prior.status = 'superseded';
      prior.actions.forEach((a) => a.status === 'pending' || a.status === 'awaiting' ? (a.status = 'cancelled') : null);
    }
    const historyBefore = state.history.slice();
    push({ kind: 'user', text });
    await generatePlan(composePlanningPrompt(historyBefore, { editingCommand: text }, editorContext()));
  });
}

/** human specify → plan_revision_1, then back to planning_prompt_1 (the loop). */
export function revise(planRevision: string) {
  const plan = activePlan();
  if (!plan) throw new Error('There is no plan to revise');
  const text = planRevision.trim();
  if (!text) throw new Error('Empty revision');
  runBusy('Revising plan…', async () => {
    const historyBefore = state.history.slice();
    plan.status = 'superseded';
    plan.actions.forEach((a) => (a.status === 'pending' || a.status === 'awaiting' ? (a.status = 'cancelled') : null));
    push({ kind: 'revision', text });
    await generatePlan(
      composePlanningPrompt(
        historyBefore,
        { goal: plan.goal, actionPlan: plan.actions.filter((a) => a.status !== 'done'), planRevision: text },
        editorContext(),
      ),
    );
  });
}

/** Accept the proposed plan: tool_1 extract → next_action_1 awaits approval. */
export function accept() {
  const plan = activePlan();
  if (!plan || plan.status !== 'proposed') throw new Error('No proposed plan to accept');
  if (!plan.actions.length) {
    plan.status = 'completed';
    persist();
    return;
  }
  plan.status = 'accepted';
  extractNextAction(plan);
  persist();
}

export function abandon() {
  const plan = activePlan();
  if (!plan) throw new Error('No active plan');
  plan.status = plan.status === 'proposed' ? 'abandoned' : 'cancelled';
  plan.actions.forEach((a) => (a.status === 'pending' || a.status === 'awaiting' ? (a.status = 'cancelled') : null));
  persist();
}

/** tool_1 extract: the first pending action of the plan. */
function extractNextAction(plan: Extract<ChatMessage, { kind: 'plan' }>) {
  const next = plan.actions.find((a) => a.status === 'pending');
  if (next) next.status = 'awaiting';
  else plan.status = 'completed';
  return next;
}

const functionCallSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', enum: ['overview', 'brainstorm', 'retrieve', 'storyboard'] },
    arguments: {
      type: 'object',
      properties: { query: { type: 'string' }, guidance: { type: 'string' } },
    },
  },
  required: ['name', 'arguments'],
};

/** model_3 translate~ → function_call_1 (validated). */
export async function toFunctionCall(action: PlanAction, history: ChatMessage[]): Promise<FunctionCall> {
  const res = await callModel<FunctionCall>({
    role: 'function',
    system: FUNCTION_CALL_SYSTEM,
    schema: functionCallSchema,
    prompt: `Recent conversation:\n${historyText(history, 6)}\n\nApproved action: ${action.action}\nContext: ${action.context}`,
  });
  return validateFunctionCall(res);
}

export function validateFunctionCall(raw: any): FunctionCall {
  const names: FunctionName[] = ['overview', 'brainstorm', 'retrieve', 'storyboard'];
  if (!raw || !names.includes(raw.name)) throw new Error(`Invalid function call: ${JSON.stringify(raw)}`);
  const args = raw.arguments ?? {};
  const fc: FunctionCall = { name: raw.name, arguments: {} };
  if (raw.name === 'retrieve') {
    if (typeof args.query !== 'string' || !args.query.trim()) throw new Error('retrieve() needs a query');
    fc.arguments.query = args.query.trim();
  }
  if ((raw.name === 'brainstorm' || raw.name === 'storyboard') && typeof args.guidance === 'string' && args.guidance.trim())
    fc.arguments.guidance = args.guidance.trim();
  return fc;
}

/**
 * human specify → action_approval_1 ('approve'), then model_3 translate, tool_1 execute,
 * tool_1 modify (append the result to the conversation history) and extract the next action.
 */
export function approve() {
  const plan = activePlan();
  const idx = plan?.actions.findIndex((a) => a.status === 'awaiting') ?? -1;
  if (!plan || idx < 0) throw new Error('No action awaiting approval');
  const action = plan.actions[idx];
  runBusy(`Running: ${action.action}`, async () => {
    action.status = 'running';
    try {
      const functionCall = await toFunctionCall(action, state.history);
      action.functionCall = functionCall;
      const result = await execute(functionCall);
      action.status = 'done';
      push({ kind: 'result', planId: plan.id, actionIndex: idx, result });
    } catch (e) {
      action.status = 'failed';
      throw e;
    } finally {
      if (plan.status === 'accepted') extractNextAction(plan);
    }
  });
}

/** action_approval_1 = 'cancel': discontinue the remaining plan. */
export const cancel = abandon;

export function clearConversation() {
  if (state.busy) throw new Error('The assistant is busy');
  state.history = [];
  persist();
}
