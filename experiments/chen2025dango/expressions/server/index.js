// HTTP API. Each route implements one transformation of design.json (see README "Design map").
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractDiffs, composeAnswers } from './diff.js';
import { syntaxCheck, explain, provenance, parseScript, dslReference } from './dsl.js';
import { executePython } from './execute.js';
import * as P from './prompts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(here, '..', 'public')));

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req.body ?? {})); }
  catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
};

const validTables = (tables) => {
  if (!Array.isArray(tables)) throw new Error('tables must be an array');
  for (const t of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name)) throw new Error(`invalid table name '${t.name}'`);
    if (!Array.isArray(t.columns) || !Array.isArray(t.rows)) throw new Error(`table '${t.name}' needs columns and rows`);
  }
  return tables;
};

app.get('/api/dsl', (_req, res) => res.json({ reference: dslReference() }));

// process 1 — tool_1 extract
app.post('/api/diffs', route(({ tables, demoTables }) => ({ tableDiffs: extractDiffs(validTables(tables), demoTables) })));

// process 2 — model_1 generate~ ; tool_1 compose
app.post('/api/clarify', route((b) => P.clarify({ ...b, tables: validTables(b.tables) })));
app.post('/api/compose', route(({ chatHistory, answers }) => ({ chatHistory: composeAnswers(chatHistory, answers) })));

// process 3 — model_1 generate~ ; model_2 decompose~ ; model_2 translate~ ; tool_2 evaluate ; tool_3 translate
app.post('/api/intent', route((b) => P.generateIntent({ ...b, tables: validTables(b.tables) })));
app.post('/api/plan', route((b) => P.decomposePlan({ tables: validTables(b.tables), intent: String(b.intent ?? '') })));
app.post('/api/script', route((b) => P.planToScript({ tables: validTables(b.tables), plan: b.plan })));
app.post('/api/check', route(({ tables, script }) => ({ syntaxCheck: syntaxCheck(script, validTables(tables)) })));
app.post('/api/explain', route(({ script }) => ({ explanation: explain(script) })));

// process 4 — model_2 modify~
app.post('/api/repair', route((b) => P.repairScript({ tables: validTables(b.tables), script: String(b.script ?? ''), syntaxCheck: b.syntaxCheck })));

// process 5 / 6 — model_3 modify~
app.post('/api/revise', route((b) => {
  const args = { tables: validTables(b.tables), script: String(b.script ?? ''), explanation: b.explanation ?? [] };
  if (b.mode === 'feedback') {
    if (!String(b.feedback ?? '').trim()) throw new Error('feedback is empty');
    return P.reviseFromFeedback({ ...args, feedback: String(b.feedback) });
  }
  return P.reviseFromExplanation(args);
}));

// process 7 — model_2 translate~ ; tool_4 execute ; tool_5 extract
app.post('/api/python', route((b) => P.scriptToPython({ tables: validTables(b.tables), script: String(b.script ?? '') })));
app.post('/api/execute', route(({ tables, script, pythonCode }) => {
  const outputs = parseScript(script).steps.map((s) => s.out);
  return executePython({ tables: validTables(tables), pythonCode: String(pythonCode ?? ''), outputs });
}));
app.post('/api/provenance', route(({ tables, script, resultTables }) => ({
  provenance: provenance(script, validTables(tables).map((t) => t.name), [...tables, ...(resultTables ?? [])]),
})));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 5173);
  app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
