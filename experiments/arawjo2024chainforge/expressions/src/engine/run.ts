// Runs a node and, first, every node upstream of it (the composed flow). Model calls are cached on
// the server, so re-running unchanged upstream prompts is instant.
import * as api from '../api';
import {
  EVALUATORS,
  RESPONSE_PRODUCERS,
  getNode,
  incoming,
  responsesInto,
  useStore,
  varInputs,
  type NodeDataMap,
  type NodeType,
} from '../store';
import type { PromptRequest, ResponseRecord } from '../types';
import { buildPromptRequests, toResponseRecord } from './combine';
import { extractChatHistory } from './chat';
import { applyRule, attachEval, matchGroundTruth } from './evaluate';
import { combine, fillTemplate, templateVars } from './templates';
import { NODE_TITLES } from '../store';

const CLIENT_CONCURRENCY = 8;

function ancestorsInOrder(id: string): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (n: string, stack: Set<string>) => {
    if (seen.has(n) || stack.has(n)) return;
    stack.add(n);
    for (const e of incoming(n)) visit(e.source, stack);
    stack.delete(n);
    seen.add(n);
    order.push(n);
  };
  visit(id, new Set());
  return order;
}

export async function runNode(id: string, opts: { fresh?: boolean } = {}) {
  const { setStatus } = useStore.getState();
  const order = ancestorsInOrder(id).filter((n) => RESPONSE_PRODUCERS.includes(getNode(n)?.type as NodeType));
  for (const n of order) {
    try {
      await executeNode(n, { fresh: opts.fresh && n === id });
    } catch (e) {
      setStatus(n, { state: 'error', message: (e as Error).message });
      if (n !== id) setStatus(id, { state: 'error', message: `Upstream node failed: ${(e as Error).message}` });
      return;
    }
  }
}

export async function runAll() {
  const { nodes, edges } = useStore.getState();
  const sinks = nodes.filter((n) => RESPONSE_PRODUCERS.includes(n.type as NodeType) && !edges.some((e) => e.source === n.id && RESPONSE_PRODUCERS.includes(getNode(e.target)?.type as NodeType)));
  for (const s of sinks) await runNode(s.id);
}

async function executeNode(id: string, { fresh }: { fresh?: boolean }) {
  const node = getNode(id)!;
  const { setStatus, setOutput } = useStore.getState();
  const type = node.type as NodeType;

  if (type === 'prompt' || type === 'chatTurn') {
    const requests = type === 'prompt' ? promptRequests(id) : chatRequests(id);
    if (requests.length === 0) throw new Error('No prompts to send. Connect inputs first.');
    setStatus(id, { state: 'running', done: 0, total: requests.length });
    const responses = await api.mapLimit(
      requests,
      CLIENT_CONCURRENCY,
      async (req): Promise<ResponseRecord> => {
        try {
          const { text } = await api.generate({ prompt: req.prompt, model: req.model, sampleIndex: req.sampleIndex, history: req.history, system: req.system, fresh });
          return toResponseRecord(id, req, text);
        } catch (e) {
          return toResponseRecord(id, req, '', (e as Error).message);
        }
      },
      (done) => setStatus(id, { state: 'running', done, total: requests.length }),
    );
    setOutput(id, responses);
    const failed = responses.filter((r) => r.error).length;
    setStatus(id, failed === responses.length ? { state: 'error', message: responses[0].error! } : { state: 'done', at: Date.now() });
    return;
  }

  if (EVALUATORS.includes(type)) {
    const input = responsesInto(id).filter((r) => !r.error);
    if (input.length === 0) throw new Error('No responses to evaluate. Connect a Prompt (or another evaluator) to this node.');
    const label = `${NODE_TITLES[type]} (${id.split('-').pop()})`;
    setStatus(id, { state: 'running', done: 0, total: input.length });

    if (type === 'simpleEval') {
      const { rule } = node.data as NodeDataMap['simpleEval'];
      if (!rule.value) throw new Error('Enter a value for the rule');
      setOutput(id, attachEval(input, id, label, 'categorical', input.map((r) => applyRule(rule, r))));
    } else if (type === 'groundTruth') {
      const { rule } = node.data as NodeDataMap['groundTruth'];
      const values = input.map((r) => matchGroundTruth(rule, r));
      if (values.every((v) => v === null)) throw new Error(`No response carries a column "${rule.column}". Is a Tabular Data node upstream?`);
      setOutput(id, attachEval(input, id, label, 'categorical', values));
    } else if (type === 'codeEval') {
      const { code } = node.data as NodeDataMap['codeEval'];
      const { scores, errors } = await api.execute({
        code,
        responses: input.map((r) => ({ text: r.text, prompt: r.prompt, model: r.model, vars: r.vars, metavars: r.metavars })),
      });
      setOutput(id, attachEval(input, id, label, 'numeric', scores, errors));
      const firstErr = errors.find(Boolean);
      if (scores.every((s) => s === null) && firstErr) throw new Error(firstErr);
    } else {
      const { prompt, settings } = node.data as NodeDataMap['llmScorer'];
      if (!prompt.trim()) throw new Error('Write the instruction for the scorer');
      const mode = type === 'llmScorer' ? 'score' : 'extract';
      const results = await api.mapLimit(
        input,
        CLIENT_CONCURRENCY,
        async (r) => {
          try {
            return await api.score({ mode, instruction: prompt, response: r.text, context: r.prompt, model: settings.model, min: settings.scaleMin, max: settings.scaleMax });
          } catch (e) {
            return { value: null, raw: `Error: ${(e as Error).message}` };
          }
        },
        (done) => setStatus(id, { state: 'running', done, total: input.length }),
      );
      setOutput(id, attachEval(input, id, label, 'numeric', results.map((x) => x.value), results.map((x) => (x.value === null ? `Unparseable: ${x.raw.slice(0, 200)}` : undefined))));
    }
    setStatus(id, { state: 'done', at: Date.now() });
  }
}

export function promptRequests(id: string): PromptRequest[] {
  const { template, settings } = getNode(id)!.data as NodeDataMap['prompt'];
  if (!template.trim()) throw new Error('Write a prompt template');
  return buildPromptRequests(template, varInputs(id), settings);
}

/** process 12: chat_histories* + followup_template + chat_settings → chat_requests* */
export function chatRequests(id: string): PromptRequest[] {
  const { template, settings, sameModel } = getNode(id)!.data as NodeDataMap['chatTurn'];
  if (!template.trim()) throw new Error('Write the follow-up message');
  const past = responsesInto(id).filter((r) => !r.error);
  if (past.length === 0) throw new Error('Connect the responses of a Prompt or Chat Turn node to "past conversations"');
  const inputs = varInputs(id);
  const requests: PromptRequest[] = [];
  for (const r of past) {
    const history = extractChatHistory(r);
    const free = templateVars(template).filter((v) => !(v in r.vars) && !(v in r.metavars));
    const missing = free.filter((v) => !inputs[v]?.length);
    if (missing.length) throw new Error(`No input values for {${missing.join('}, {')}}`);
    for (const c of combine(free, inputs)) {
      const vars = { ...r.vars, ...c.vars };
      const metavars = { ...r.metavars, ...c.metavars };
      const prompt = fillTemplate(template, vars, metavars);
      const models = sameModel ? [r.model] : settings.models;
      for (const model of models)
        for (let s = 0; s < Math.max(1, settings.n); s++)
          requests.push({ prompt, template, model, sampleIndex: s, vars, metavars, history, system: settings.systemPrompt || undefined });
    }
  }
  return requests;
}

/** Number of requests a node would send, for the preview counter (no model calls). */
export function previewCount(id: string): number | string {
  try {
    const t = getNode(id)?.type;
    return t === 'prompt' ? promptRequests(id).length : t === 'chatTurn' ? chatRequests(id).length : 0;
  } catch (e) {
    return (e as Error).message;
  }
}
