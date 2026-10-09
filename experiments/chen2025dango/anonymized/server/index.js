import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from './models.js';
import * as T from './tools.js';

const app = express();
app.use(express.json({ limit: '50mb' }));

const route = (p, fn) => app.post(p, async (req, res) => {
  try { res.json(await fn(req.body)); }
  catch (e) { console.error(p, e); res.status(500).json({ error: e.message }); }
});

const MAX_REPAIRS = 3;

// P4: [model_2 modify]~ -> [tool_2 evaluate], looping in code until the evaluation passes.
async function repairLoop({ tables, code, evaluation }) {
  const rounds = [];
  let rounds_left = MAX_REPAIRS;
  while (!evaluation.ok && rounds_left-- > 0) {
    rounds.push({ code, evaluation });
    code = await M.repairCode({ tables, code, evaluation });
    evaluation = await T.evaluateCode({ tables, code });
  }
  return { code, evaluation, repairs: rounds };
}

// P2 · model_1 generate -> r6
route('/api/p2/questions', async ({ tables, outputSpecs, task, context }) =>
  ({ questions: await M.generateQuestions({ tables, outputSpecs, task, context }) }));

// P3 · model_1 generate -> model_2 decompose -> model_2 translate -> tool_2 evaluate (+P4 when it fails)
// tool_3 translate (code -> explanation) runs in the browser (web/src/tools.ts).
route('/api/p3/refine', async ({ tables, outputSpecs, task, context }) =>
  ({ refinedTask: await M.generateRefinedTask({ tables, outputSpecs, task, context }) }));
route('/api/p3/plan', async ({ tables, refinedTask }) => ({ plan: await M.decomposePlan({ tables, refinedTask }) }));
route('/api/p3/code', async ({ tables, refinedTask, plan }) => ({ code: await M.translatePlanToCode({ tables, refinedTask, plan }) }));

// tool_2 evaluate (P3 / P4)
route('/api/evaluate', async ({ tables, code }) => ({ evaluation: await T.evaluateCode({ tables, code }) }));
// P4 loop
route('/api/p4/repair', repairLoop);

// P5 · model_3 modify from edited explanation
route('/api/p5/code-from-explanation', async ({ tables, code, explanation }) =>
  ({ code: await M.codeFromExplanation({ tables, code, explanation }) }));
// P6 · model_3 modify from instruction
route('/api/p6/edit', async ({ tables, code, explanation, instruction }) =>
  ({ code: await M.editCodeByInstruction({ tables, code, explanation, instruction }) }));

// P7 · model_2 translate -> tool_4 execute (tool_5 runs in the browser)
route('/api/p7/run', async ({ tables, code }) => {
  const tracedCode = await M.instrumentCode({ tables, code });
  const { intermediates, error } = await T.executeTraced({ tables, tracedCode });
  return { tracedCode, intermediates, error };
});

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
app.use(express.static(dist));
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
