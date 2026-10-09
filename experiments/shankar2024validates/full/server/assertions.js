// tool_2: assertion selection + execution (processes 4 and 5), and tool_3 Multi-Eval (process 9).
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { generateCodeAssertions, generateGraderPrompts, gradeWithPrompt } from './models.js';
import { newId, save } from './session.js';

const RUNNER = path.join(path.dirname(new URL(import.meta.url).pathname), 'pyrunner.py');
const PY = process.env.PYTHON || 'python3';
const LLM_BATCH = Number(process.env.LLM_BATCH || 8);

/** [tool_2 select]: criteria_2* -> code_criteria_1* and llm_criteria_1* */
export function splitCriteria(criteria) {
  const selected = criteria.filter((c) => c.selected);
  return {
    code_criteria: selected.filter((c) => c.evaluator === 'code'),
    llm_criteria: selected.filter((c) => c.evaluator === 'llm'),
  };
}

/**
 * [tool_2 execute]: run one Python assertion over pairs.
 * @returns {Promise<{error: string|null, results: {id: string, pass: boolean|null, error: string|null}[]}>}
 */
export function runCodeAssertion(code, pairs, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const child = spawn(PY, ['-I', RUNNER], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); resolve({ error: String(e), results: [] }); });
    child.on('close', () => {
      clearTimeout(timer);
      try { resolve(JSON.parse(out)); }
      catch { resolve({ error: (err || 'execution failed or timed out').slice(-400), results: [] }); }
    });
    child.stdin.end(JSON.stringify({ code, items: pairs.map((p) => ({ id: p.id, inputs: p.vars, output: p.output })) }));
  });
}

async function runLLMAssertion(prompt, pairs) {
  const verdicts = new Map();
  const batches = [];
  for (let i = 0; i < pairs.length; i += LLM_BATCH) batches.push(pairs.slice(i, i + LLM_BATCH));
  await Promise.all(batches.map(async (b) => {
    try {
      const v = await gradeWithPrompt({ graderPrompt: prompt, pairs: b });
      for (const [k, x] of v) verdicts.set(k, x);
    } catch {
      for (const p of b) verdicts.set(p.id, null);
    }
  }));
  return verdicts;
}

/**
 * Processes 4 and 5, started together when the developer requests implementation.
 * Results are written into the session as they arrive so process 6 can use them while running.
 */
export async function implementCriteria(session) {
  const { code_criteria, llm_criteria } = splitCriteria(session.criteria);
  const pairs = session.pipeline_pairs;
  const job = (session.jobs.implement = { status: 'running', total: code_criteria.length + llm_criteria.length, done: 0, errors: [], started_at: Date.now() });
  save(session);

  const codeTasks = code_criteria.map(async (c) => {
    try {
      const sources = await generateCodeAssertions({ criterion: c, pipeline_pairs: pairs });
      if (!sources.length) throw new Error('no valid candidates');
      await Promise.all(sources.map(async (code) => {
        const a = { id: newId('ca'), criterion_id: c.id, code, error: null };
        session.code_assertions.push(a);
        const res = await runCodeAssertion(code, pairs);
        a.error = res.error;
        for (const r of res.results) session.code_results.push({ assertion_id: a.id, pair_id: r.id, pass: r.pass, error: r.error });
        save(session);
      }));
    } catch (e) {
      job.errors.push(`${c.name}: ${e.message}`);
    }
    job.done++;
    save(session);
  });

  const llmTasks = llm_criteria.map(async (c) => {
    try {
      const prompts = await generateGraderPrompts({ criterion: c, pipeline_pairs: pairs });
      if (!prompts.length) throw new Error('no valid grader prompts');
      const created = prompts.map((prompt) => ({ id: newId('gp'), criterion_id: c.id, prompt }));
      session.grader_prompts.push(...created);
      save(session);
      await Promise.all(created.map(async (g) => {
        const v = await runLLMAssertion(g.prompt, pairs);
        for (const [pid, pass] of v) session.llm_results.push({ assertion_id: g.id, pair_id: pid, pass });
        save(session);
      }));
    } catch (e) {
      job.errors.push(`${c.name}: ${e.message}`);
    }
    job.done++;
    save(session);
  });

  await Promise.all([...codeTasks, ...llmTasks]);
  job.status = 'done';
  job.finished_at = Date.now();
  save(session);
}

/**
 * Process 9 — [tool_3 execute]: run the selected evaluators across pipeline outputs.
 * -> evaluation_results_1 rows {pair_id, criterion_id, pass, error}
 */
export async function runMultiEval(session) {
  const job = (session.jobs.multieval = { status: 'running', total: session.selected_assertions.length, done: 0, errors: [], started_at: Date.now() });
  save(session);
  const pairs = session.pipeline_pairs;
  const rows = [];
  await Promise.all(session.selected_assertions.map(async (s) => {
    try {
      if (s.kind === 'code') {
        const res = await runCodeAssertion(s.code, pairs);
        if (res.error) throw new Error(res.error);
        for (const r of res.results) rows.push({ pair_id: r.id, criterion_id: s.criterion_id, pass: r.pass, error: r.error });
      } else {
        const v = await runLLMAssertion(s.prompt, pairs);
        for (const [pid, pass] of v) rows.push({ pair_id: pid, criterion_id: s.criterion_id, pass, error: pass == null ? 'no verdict' : null });
      }
    } catch (e) {
      job.errors.push(`${s.criterion_name}: ${e.message}`);
    }
    job.done++;
    save(session);
  }));
  session.evaluation_results = rows;
  job.status = 'done';
  save(session);
}
