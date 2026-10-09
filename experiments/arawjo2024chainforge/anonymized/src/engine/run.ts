/**
 * Orchestrates the steps after a human presses Run.
 *  runPromptNode  : P1/P3/P4/P6/P10/P11/P12  tool compose → [model_1 generate]~ → tool compose → (cascade tool evaluate)
 *  runEvaluator   : P4/P6/P10 tool evaluate, P5 tool execute, P7 model_2 evaluate, P8 model_2 extract
 */
import { api, pool } from '../api';
import { useStore } from '../store';
import type { CodeEvalData, EvalValue, LLMExtractData, LLMScorerData, SimpleEvalData } from '../types';
import { attachEval, simpleEvaluate } from './evaluate';
import { expandChatNode, expandPromptNode, requestText, toRecords } from './expand';
import { incoming, kindOf, nodeOf, outgoing, outputRecords } from './graph';

const CONFIRM_ABOVE = 40;
const CONCURRENCY = 4;

export async function runPromptNode(id: string) {
  const st = useStore.getState();
  const g = st.graph();
  const kind = kindOf(g, id);
  const exp = kind === 'chat' ? expandChatNode(g, id) : expandPromptNode(g, id);
  if (exp.errors.length) {
    st.setStatus(id, { running: false, error: exp.errors.join(' ') });
    return;
  }
  if (exp.requests.length > CONFIRM_ABOVE && !confirm(`This will make ${exp.requests.length} model calls. Continue?`)) return;

  const signature = JSON.stringify(nodeOf(g, id)?.data);
  st.setStatus(id, { running: true, done: 0, total: exp.requests.length, error: undefined });
  const responses = await pool(
    exp.requests,
    CONCURRENCY,
    async (r) => {
      try {
        const out = await api.generate({ prompt: requestText(r), system: r.system, model: r.model });
        return { text: out.text };
      } catch (e: any) {
        return { error: e.message as string };
      }
    },
    (done) => useStore.getState().setStatus(id, { done }),
  );
  const records = toRecords(id, exp.requests, responses);
  const failed = records.filter((r) => r.error).length;
  useStore.getState().setRecords(id, records);
  useStore.getState().setStatus(id, {
    running: false,
    signature,
    error: failed ? `${failed} of ${records.length} calls failed: ${records.find((r) => r.error)?.error}` : undefined,
  });

  // P4/P10: generation is followed directly by [tool evaluate] of connected simple evaluators
  await cascade(id);
}

/** re-run deterministic evaluators downstream of a node (through split nodes too) */
async function cascade(id: string, seen = new Set<string>()) {
  if (seen.has(id)) return;
  seen.add(id);
  const g = useStore.getState().graph();
  for (const e of outgoing(g, id)) {
    const k = kindOf(g, e.target);
    if (k === 'simpleeval') await runEvaluator(e.target);
    if (k === 'split') await cascade(e.target, seen);
  }
}

export async function runEvaluator(id: string) {
  const st = useStore.getState();
  const g = st.graph();
  const node = nodeOf(g, id);
  const src = incoming(g, id)[0];
  if (!node || !src) {
    st.setStatus(id, { error: 'Connect a node with responses to this evaluator.' });
    return;
  }
  const records = outputRecords(g, src.source).filter((r) => !r.error);
  if (!records.length) {
    st.setStatus(id, { error: 'No responses to evaluate yet — run the upstream prompt first.' });
    return;
  }
  const signature = JSON.stringify(node.data);
  st.setStatus(id, { running: true, done: 0, total: records.length, error: undefined });
  const progress = (done: number) => useStore.getState().setStatus(id, { done });

  let values: { value: EvalValue; explanation?: string; error?: string }[] = [];
  let kind: 'categorical' | 'numeric' = 'numeric';
  try {
    switch (node.type) {
      case 'simpleeval': {
        kind = 'categorical';
        const spec = (node.data as SimpleEvalData).spec;
        values = records.map((r) => simpleEvaluate(spec, r));
        break;
      }
      case 'codeeval': {
        const d = node.data as CodeEvalData;
        const out = await api.execute({
          language: d.language,
          code: d.code,
          items: records.map((r) => ({ text: r.response, prompt: r.prompt, vars: r.vars, metavars: r.metavars, model: r.model })),
        });
        values = out.results;
        break;
      }
      case 'llmscorer': {
        const d = node.data as LLMScorerData;
        values = await pool(
          records,
          CONCURRENCY,
          async (r) => {
            try {
              const o = await api.score({ criteria: d.criteria, min: d.min, max: d.max, prompt: r.prompt, response: r.response, model: d.model });
              return { value: o.score, explanation: o.explanation, error: o.error };
            } catch (e: any) {
              return { value: null, error: e.message };
            }
          },
          progress,
        );
        break;
      }
      case 'llmextract': {
        const d = node.data as LLMExtractData;
        values = await pool(
          records,
          CONCURRENCY,
          async (r) => {
            try {
              const o = await api.extract({ instruction: d.instruction, response: r.response, model: d.model });
              return { value: o.value, error: o.error };
            } catch (e: any) {
              return { value: null, error: e.message };
            }
          },
          progress,
        );
        break;
      }
    }
  } catch (e: any) {
    useStore.getState().setStatus(id, { running: false, error: e.message });
    return;
  }
  const evaluated = attachEval(records, values, kind, id);
  useStore.getState().pushEvalRun(id, { at: Date.now(), records: evaluated });
  const errs = evaluated.filter((r) => r.eval.error);
  useStore.getState().setStatus(id, {
    running: false,
    signature,
    error: errs.length ? `${errs.length} of ${evaluated.length} not scored: ${errs[0].eval.error}` : undefined,
  });
}
