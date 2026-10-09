import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getState, setState, resetState, commitCriteria, newId } from './state.js';
import * as T from './tools.js';
import * as M from './prompts.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const JUDGE_BATCH = 15;

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.static(path.join(ROOT, 'public')));

  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    console.error(e);
    res.status(e.status || 500).json({ error: e.message || String(e) });
  });
  const fail = (status, message) => Object.assign(new Error(message), { status });

  app.get('/api/state', (req, res) => res.json(view()));
  app.post('/api/reset', (req, res) => { resetState(); res.json(view()); });

  // Process start: r1 + r2*
  app.post('/api/data', wrap((req, res) => {
    let { prompt, outputsText, sample } = req.body || {};
    if (sample) {
      const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/sample.json'), 'utf8'));
      prompt = s.prompt; outputsText = JSON.stringify(s.outputs);
    }
    if (typeof prompt !== 'string' || !prompt.trim()) throw fail(400, 'A prompt is required');
    const outputs = T.parseOutputs(outputsText || '[]');
    if (!outputs.length) throw fail(400, 'At least one output is required');
    if (new Set(outputs.map((o) => o.id)).size !== outputs.length) throw fail(400, 'Output ids must be unique');
    resetState();
    setState({ prompt: prompt.trim(), outputs });
    res.json(view());
  }));

  // P2 [tool_1 select] -> r5
  app.get('/api/grading/next', (req, res) => {
    const s = getState();
    const skip = String(req.query.skip || '').split(',').filter(Boolean);
    res.json({ output: T.selectOutputToGrade(s.outputs, s.grades, skip) });
  });

  // P2 / P6 [human evaluate] -> r3 (and r12_2 via the join)
  app.post('/api/grades', wrap((req, res) => {
    const { outputId, grade, note } = req.body || {};
    const s = getState();
    if (!s.outputs.some((o) => o.id === outputId)) throw fail(400, 'Unknown output');
    if (!['good', 'bad'].includes(grade)) throw fail(400, 'Grade must be good or bad');
    const grades = s.grades.filter((g) => g.outputId !== outputId);
    grades.push({ outputId, grade, note: typeof note === 'string' ? note.trim() : '', at: new Date().toISOString() });
    setState({ grades });
    res.json(view());
  }));
  app.delete('/api/grades/:id', (req, res) => {
    setState({ grades: getState().grades.filter((g) => g.outputId !== req.params.id) });
    res.json(view());
  });

  // P1 [model_1 generate]~ -> r4_1* (held as suggestions until the human reviews them)
  app.post('/api/criteria/generate', wrap(async (req, res) => {
    const s = getState();
    if (!s.prompt || !s.outputs.length) throw fail(400, 'Load a prompt and outputs first');
    const suggestions = (await M.generateCriteria({ prompt: s.prompt, outputs: s.outputs, grades: s.grades }))
      .map((c) => ({ ...c, id: newId('c'), source: 'model' }));
    setState({ criteriaSuggestions: suggestions });
    res.json(view());
  }));

  // P1 [human modify] -> r4_2, P3 [human specify] -> r4_2, P10 [human modify] -> r4_3
  app.put('/api/criteria', wrap((req, res) => {
    const { criteria, label, clearSuggestions, remainingSuggestions } = req.body || {};
    if (!Array.isArray(criteria)) throw fail(400, 'criteria must be an array');
    const clean = criteria.map((c) => {
      if (!c || typeof c.name !== 'string' || !c.name.trim()) throw fail(400, 'Every criterion needs a name');
      return {
        id: c.id || newId('c'), name: c.name.trim(), description: String(c.description || '').trim(),
        implementation: c.implementation === 'code' ? 'code' : 'llm', source: c.source === 'model' ? 'model' : 'human',
      };
    });
    commitCriteria(clean, label || 'edited');
    if (clearSuggestions) setState({ criteriaSuggestions: [] });
    else if (Array.isArray(remainingSuggestions)) {
      const ids = new Set(remainingSuggestions);
      setState({ criteriaSuggestions: (getState().criteriaSuggestions || []).filter((c) => ids.has(c.id)) });
    }
    res.json(view());
  }));
  app.post('/api/criteria/suggestions/clear', (req, res) => { setState({ criteriaSuggestions: [] }); res.json(view()); });
  app.post('/api/criteria/revert', wrap((req, res) => {
    const v = getState().criteriaHistory.find((h) => h.version === Number(req.body?.version));
    if (!v) throw fail(404, 'No such version');
    commitCriteria(v.criteria, `reverted to v${v.version}`);
    res.json(view());
  }));

  // P4: [tool_2 select] -> r6*, [model_2 generate]~ -> r7*, [tool_2 execute] -> r8
  app.post('/api/candidates/code', wrap(async (req, res) => {
    const s = getState();
    const targets = pick(T.selectCriteriaByImplementation(s.criteria, 'code'), req.body?.criterionIds);
    if (!targets.length) throw fail(400, 'No criteria with implementation "code"');
    const errors = [];
    const generated = await Promise.all(targets.map(async (c) => {
      try {
        const list = await M.generateAssertions({ criterion: c, outputs: s.outputs });
        return list.map((a) => ({ id: newId('a'), criterionId: c.id, criterionDescription: c.description, kind: 'code', code: a.code, rationale: a.rationale }));
      } catch (e) { errors.push(`${c.name}: ${e.message}`); return []; }
    }));
    const fresh = generated.flat();
    const results = { ...getState().results };
    for (const k of fresh) results[k.id] = T.executeAssertion(k.code, getState().outputs);
    replaceCandidates(targets, fresh, results);
    res.json({ ...view(), errors });
  }));

  // P5: [tool_2 select] -> r9*, [model_2 generate]~ -> r10*, [model_3 evaluate] -> r11
  app.post('/api/candidates/llm', wrap(async (req, res) => {
    const s = getState();
    const targets = pick(T.selectCriteriaByImplementation(s.criteria, 'llm'), req.body?.criterionIds);
    if (!targets.length) throw fail(400, 'No criteria with implementation "llm"');
    const errors = [];
    const generated = await Promise.all(targets.map(async (c) => {
      try {
        const list = await M.generateJudgePrompts({ criterion: c, outputs: s.outputs });
        return list.map((p) => ({ id: newId('j'), criterionId: c.id, criterionDescription: c.description, kind: 'llm', prompt: p }));
      } catch (e) { errors.push(`${c.name}: ${e.message}`); return []; }
    }));
    const fresh = generated.flat();
    const results = { ...getState().results };
    await Promise.all(fresh.map(async (k) => {
      try { results[k.id] = await runJudge(k.prompt, s.outputs); } catch (e) {
        errors.push(`judge ${k.id}: ${e.message}`);
        results[k.id] = Object.fromEntries(s.outputs.map((o) => [o.id, { pass: null, error: e.message }]));
      }
    }));
    replaceCandidates(targets, fresh, results);
    res.json({ ...view(), errors });
  }));

  // P7: [human specify] r17 -> [tool_1 select] -> r18*
  app.post('/api/selection', wrap((req, res) => {
    const threshold = Number(req.body?.threshold);
    if (!(threshold >= 0 && threshold <= 1)) throw fail(400, 'Threshold must be between 0 and 1');
    const s = getState();
    const ev = T.evaluateAlignment(s.outputs, s.grades, s.results);
    const { selected, unmet } = T.selectAssertions(s.criteria, s.candidates.filter((k) => !k.stale), ev, threshold);
    setState({ threshold, selected, unmet, selectedAt: new Date().toISOString(), gradesAtSelection: s.grades.length });
    res.json(view());
  }));

  // P9: [human specify] r22 -> [tool_3 execute] -> r23 -> [tool_3 compose] -> r24
  app.post('/api/run', wrap(async (req, res) => {
    const scope = ['all', 'failing', 'passing'].includes(req.body?.scope) ? req.body.scope : 'all';
    const s = getState();
    if (!s.selected.length) throw fail(400, 'Select implementations first (Report tab)');
    const runResults = await T.executeSelected(s.selected, s.candidates, s.outputs, s.results, runJudge);
    const resultsTable = T.composeResults({ outputs: s.outputs, grades: s.grades, selected: s.selected, criteria: s.criteria, runResults, scope });
    setState({ runScope: scope, runResults, resultsTable });
    res.json(view());
  }));
  app.get('/api/run.csv', (req, res) => {
    const t = getState().resultsTable;
    if (!t) return res.status(404).send('No results yet');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="results.csv"');
    res.send(T.resultsToCsv(t));
  });
  app.get('/api/selected.json', (req, res) => {
    const s = getState();
    res.setHeader('Content-Disposition', 'attachment; filename="evaluators.json"');
    res.json(s.selected.map((x) => {
      const k = s.candidates.find((c) => c.id === x.candidateId);
      const c = s.criteria.find((y) => y.id === x.criterionId);
      return { criterion: c?.name, description: c?.description, kind: k?.kind, code: k?.code, judgePrompt: k?.prompt };
    }));
  });

  return app;
}

function pick(list, ids) { return Array.isArray(ids) && ids.length ? list.filter((c) => ids.includes(c.id)) : list; }

function replaceCandidates(targets, fresh, results) {
  const targetIds = new Set(targets.map((c) => c.id));
  const s = getState();
  const kept = s.candidates.filter((k) => !targetIds.has(k.criterionId));
  const keep = new Set([...kept, ...fresh].map((k) => k.id));
  setState({
    candidates: [...kept, ...fresh],
    results: Object.fromEntries(Object.entries(results).filter(([k]) => keep.has(k))),
    selected: s.selected.filter((x) => keep.has(x.candidateId)),
  });
}

/** model_3 over all outputs, in batches; returns {outputId: {pass, reason}}. */
async function runJudge(judgePrompt, outputs) {
  const batches = [];
  for (let i = 0; i < outputs.length; i += JUDGE_BATCH) batches.push(outputs.slice(i, i + JUDGE_BATCH));
  const rows = (await Promise.all(batches.map((b) => M.judgeOutputs({ judgePrompt, outputs: b })))).flat();
  return Object.fromEntries(rows.map((r) => [r.outputId, { pass: r.pass, reason: r.reason, error: r.error }]));
}

/** State plus derived representations (P6 and P8 run whenever their inputs change). */
export function view() {
  const s = getState();
  const ev = T.evaluateAlignment(s.outputs, s.grades, s.results); // P6 tool_1 evaluate: r12, r13, r14, r15
  const suggestedOutputId = T.selectMostInformativeOutput(ev.records); // P6 tool_1 select: r16
  let report = null;
  if (s.selected.length) { // P8 tool_1 evaluate: r19 + r20*, tool_3 translate: r21
    const { card, tables } = T.evaluateSelected(s.selected, ev.records, s.criteria);
    report = { card, tables, chart: T.translateToChart(tables, card) };
  }
  return { ...s, evaluation: ev, suggestedOutputId, report };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
