/**
 * [tool compose] steps that turn the composed graph into model requests, and model responses into records.
 *  P1  r4  → r5      expandPromptNode
 *  P3  r12 → r13 → r14 expandChatNode
 *  P4/P6/P10/P11/P12 reuse expandPromptNode (r19, r31, r51, r60, r66)
 *  r6 → r7 (and r15→r16, r20→r21, ...) toRecords
 */
import type { ChatMessage, ChatTurnData, LLMRequest, ModelSettings, PromptData, ResponseRecord } from '../types';
import { type GraphState, incoming, nodeOf, sourceItems, type SourceItem } from './graph';
import { extractVars, fillTemplate } from './template';

export interface Expansion {
  requests: LLMRequest[];
  /** r13: filled prompts before model × sample multiplication */
  filled: string[];
  errors: string[];
}

interface Combo {
  vars: Record<string, string>;
  metavars: Record<string, string>;
}

/** cartesian product over distinct source nodes; vars fed by the same node move together (same row/item) */
export function combinations(g: GraphState, nodeId: string, template: string): { combos: Combo[]; errors: string[] } {
  const vars = extractVars(template);
  const errors: string[] = [];
  const bySource = new Map<string, string[]>();
  for (const v of vars) {
    const e = incoming(g, nodeId, v)[0];
    if (!e) {
      errors.push(`Variable {${v}} is not connected to an input.`);
      continue;
    }
    bySource.set(e.source, [...(bySource.get(e.source) ?? []), v]);
  }
  if (errors.length) return { combos: [], errors };

  let combos: Combo[] = [{ vars: {}, metavars: {} }];
  for (const [src, names] of bySource) {
    const perVar: SourceItem[][] = names.map((v) => sourceItems(g, src, v));
    const count = Math.min(...perVar.map((l) => l.length));
    if (count === 0) {
      errors.push(`Input "${nodeOf(g, src)?.data?.label ?? src}" for {${names.join('}, {')}} has no values (run it first?).`);
      continue;
    }
    const next: Combo[] = [];
    for (const c of combos) {
      for (let i = 0; i < count; i++) {
        const vs = { ...c.vars };
        const ms = { ...c.metavars };
        names.forEach((v, k) => {
          const item = perVar[k][i];
          Object.assign(vs, item.vars);
          Object.assign(ms, item.metavars);
          vs[v] = item.value;
        });
        next.push({ vars: vs, metavars: ms });
      }
    }
    combos = next;
  }
  return { combos: errors.length ? [] : combos, errors };
}

function multiply(nodeId: string, template: string, settings: ModelSettings, combos: Combo[], history?: ChatMessage[]): Expansion {
  const filled: string[] = [];
  const requests: LLMRequest[] = [];
  const models = settings.models.length ? settings.models : ['haiku'];
  const n = Math.max(1, Math.min(20, Math.floor(settings.n || 1)));
  combos.forEach((c, ci) => {
    const prompt = fillTemplate(template, c.vars, c.metavars);
    filled.push(prompt);
    for (const model of models)
      for (let s = 0; s < n; s++)
        requests.push({
          id: `${nodeId}:${ci}:${model}:${s}`,
          template,
          prompt,
          system: settings.system,
          model,
          sample: s,
          vars: c.vars,
          metavars: c.metavars,
          history,
        });
  });
  return { requests, filled, errors: [] };
}

export function expandPromptNode(g: GraphState, nodeId: string): Expansion {
  const d = nodeOf(g, nodeId)?.data as PromptData;
  if (!d?.template?.trim()) return { requests: [], filled: [], errors: ['The prompt is empty.'] };
  const { combos, errors } = combinations(g, nodeId, d.template);
  if (errors.length) return { requests: [], filled: [], errors };
  return multiply(nodeId, d.template, d.settings, combos);
}

/** P3: fill the follow-up template (r11) with inputs (r2) → r13, then attach history (r10) → r14 */
export function expandChatNode(g: GraphState, nodeId: string): Expansion {
  const d = nodeOf(g, nodeId)?.data as ChatTurnData;
  if (!d?.template?.trim()) return { requests: [], filled: [], errors: ['The follow-up message is empty.'] };
  const { combos, errors } = combinations(g, nodeId, d.template);
  if (errors.length) return { requests: [], filled: [], errors };
  const history = d.history.filter((m) => m.content.trim() !== '');
  return multiply(nodeId, d.template, d.settings, combos, history);
}

/** the text actually sent to the model for a request (history is rendered as a transcript) */
export function requestText(r: LLMRequest): string {
  if (!r.history?.length) return r.prompt;
  const transcript = r.history.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n');
  return `Here is the conversation so far:\n\n${transcript}\n\nContinue the conversation as the Assistant, replying to the user's next message.\n\nUser: ${r.prompt}`;
}

/** r6 → r7: model responses composed into response records */
export function toRecords(nodeId: string, requests: LLMRequest[], responses: { text?: string; error?: string }[]): ResponseRecord[] {
  return requests.map((r, i) => ({
    id: r.id,
    sourceNode: nodeId,
    template: r.template,
    prompt: r.prompt,
    model: r.model,
    sample: r.sample,
    vars: r.vars,
    metavars: r.metavars,
    history: r.history,
    response: responses[i]?.text ?? '',
    error: responses[i]?.error,
  }));
}
