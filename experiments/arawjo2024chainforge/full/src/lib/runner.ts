// Executes nodes: the tool compose -> model generate -> tool compose -> tool evaluate chain.
import type { EvalValue, LLMSpec, ResponseRecord, RunSnapshot, SimpleRule } from '../types';
import { attachEvals, buildPromptRequests, inputResponses, toResponseRecord, topoOrder, EVAL_NODES, type Graph } from './flow';
import { generate, score, extract, execute, pool } from './api';
import { applySimpleRule } from './evaluate';

export interface FlowApi {
  getGraph: () => Graph;
  update: (id: string, patch: Record<string, unknown>) => void;
}

const CONCURRENCY = 4;
const now = () => new Date().toLocaleTimeString();

function pushHistory(data: Record<string, any>): RunSnapshot[] {
  const history: RunSnapshot[] = data.history ?? [];
  if (!data.results?.length) return history;
  return [...history, { at: data.lastRunAt ?? '', results: data.results }].slice(-5);
}

/** Prompt / Chat Turn node: build requests, query each LLM n times, collect response records. */
export async function runPromptNode(api: FlowApi, id: string) {
  const g = api.getGraph();
  const n = g.nodes.find((x) => x.id === id)!;
  const { requests, missing } = buildPromptRequests(g, id);
  if (missing.length) throw new Error(`Connect an input to: ${missing.map((m) => `{${m}}`).join(', ')}`);
  const llms: LLMSpec[] = n.data.llms ?? [];
  if (!llms.length) throw new Error('Add at least one model');
  const nSamples = Math.max(1, Number(n.data.n) || 1);
  const pairs: { req: (typeof requests)[number]; llm: LLMSpec }[] = [];
  for (const req of requests) {
    if (n.type === 'chat' && n.data.continueSameModel && req.llm) {
      const same = llms.find((l) => l.label === req.llm) ?? { ...llms[0], label: req.llm };
      pairs.push({ req, llm: same });
    } else for (const llm of llms) pairs.push({ req, llm });
  }
  const total = pairs.length * nSamples;
  api.update(id, { status: 'running', progress: { done: 0, total }, error: undefined });
  const tasks = pairs.flatMap(({ req, llm }) =>
    Array.from({ length: nSamples }, () => () => generate(llm, req.prompt, req.history).then((t) => ({ ok: true, t }), (e) => ({ ok: false, t: String(e.message || e) }))),
  );
  const results = await pool(tasks, CONCURRENCY, (done) => api.update(id, { progress: { done, total } }));
  const responses: ResponseRecord[] = pairs.map(({ req, llm }, i) => {
    const outs = results.slice(i * nSamples, (i + 1) * nSamples);
    return toResponseRecord(req, llm, outs.filter((o) => o.ok).map((o) => o.t), outs.filter((o) => !o.ok).map((o) => o.t));
  });
  const errors = responses.flatMap((r) => r.errors);
  api.update(id, {
    status: errors.length && errors.length === total ? 'error' : 'done',
    error: errors.length ? `${errors.length}/${total} calls failed: ${errors[0]}` : undefined,
    responses,
    lastRunAt: now(),
  });
}

/** Evaluator nodes: score every sample of the incoming responses, attach scores, keep earlier runs. */
export async function runEvalNode(api: FlowApi, id: string) {
  const g = api.getGraph();
  const n = g.nodes.find((x) => x.id === id)!;
  const responses = inputResponses(g, id);
  if (!responses.length) throw new Error('No responses yet: connect and run a Prompt node first');
  const key: string = n.data.name || id;
  const values = new Map<string, EvalValue[]>();
  const total = responses.reduce((s, r) => s + r.texts.length, 0);
  api.update(id, { status: 'running', progress: { done: 0, total }, error: undefined });

  if (n.type === 'simpleEval') {
    const rule = n.data.rule as SimpleRule;
    for (const r of responses) values.set(r.id, r.texts.map((t) => applySimpleRule(rule, t, r)));
  } else if (n.type === 'codeEval') {
    const items = responses.flatMap((r) => r.texts.map((text) => ({ text, prompt: r.prompt, vars: r.vars, meta: r.meta, llm: r.llm })));
    const { results } = await execute(n.data.language, n.data.code, items);
    let k = 0;
    const errs = results.filter((x) => x.error);
    for (const r of responses) values.set(r.id, r.texts.map(() => results[k++].value));
    if (errs.length) api.update(id, { error: `${errs.length} item(s) failed: ${errs[0].error}` });
  } else {
    const llm: LLMSpec = n.data.llm;
    const prompt: string = n.data.prompt;
    if (!prompt?.trim()) throw new Error('Write a prompt first');
    const raw: Record<string, string[]> = {};
    const flat = responses.flatMap((r) => r.texts.map((t, i) => ({ r, t, i })));
    const call = n.type === 'llmScorer'
      ? (t: string) => score(llm, prompt, t).then((x) => ({ v: x.score, raw: x.raw }))
      : (t: string) => extract(llm, prompt, t).then((x) => ({ v: x.value, raw: x.raw }));
    const outs = await pool(flat.map(({ t }) => () => call(t).catch((e) => ({ v: null, raw: `ERROR: ${e.message}` }))), CONCURRENCY,
      (done) => api.update(id, { progress: { done, total } }));
    flat.forEach(({ r, i }, k) => {
      if (!values.has(r.id)) values.set(r.id, r.texts.map(() => null));
      values.get(r.id)![i] = outs[k].v;
      (raw[r.id] ??= r.texts.map(() => ''))[i] = outs[k].raw;
    });
    const bad = outs.filter((o) => o.v === null).length;
    api.update(id, { raw, error: bad ? `${bad}/${total} outputs not in the required numeric format` : undefined });
  }

  const results = attachEvals(responses, key, values);
  const cur = api.getGraph().nodes.find((x) => x.id === id)!;
  api.update(id, { status: 'done', results, history: pushHistory(cur.data), lastRunAt: now(), progress: { done: total, total } });
}

export async function runNode(api: FlowApi, id: string) {
  const n = api.getGraph().nodes.find((x) => x.id === id);
  if (!n) return;
  try {
    if (n.type === 'prompt' || n.type === 'chat') await runPromptNode(api, id);
    else if (EVAL_NODES.includes(n.type ?? '')) await runEvalNode(api, id);
  } catch (e: any) {
    api.update(id, { status: 'error', error: String(e.message || e) });
    throw e;
  }
}

/** Run every runnable node in dependency order (collect -> evaluate -> visualize). */
export async function runPipeline(api: FlowApi) {
  for (const id of topoOrder(api.getGraph())) await runNode(api, id);
}
