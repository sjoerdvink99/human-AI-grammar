import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import * as P from './prompts';
import { validateSourceLocations } from '../src/tools/highlight';

const app = express();
app.use(express.json({ limit: '20mb' }));

const route = (p: string, fn: (body: any) => Promise<unknown>) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

// Process 1
route('/api/tour', async (b) => ({ tour_steps: await P.generateTourSteps(b.system_spec) }));
// Process 2
route('/api/insights/functions', async (b) => ({ function_calls: await P.selectFunctions(b) }));
route('/api/insights/evaluate', async (b) => ({ assessed_insights: await P.evaluateInsights(b) }));
// Process 3
route('/api/questions/types', async (b) => ({ insight_types: await P.selectInsightTypes(b) }));
route('/api/questions/propose', async (b) => ({ proposed_questions: await P.proposeQuestions(b) }));
route('/api/questions/insights', async (b) => ({ text_insights: await P.generateTextInsights(b) }));
// Process 4
route('/api/qa', async (b) => {
  const out = await P.answerQuestion(b);
  return { answer: out.answer, source_locations: validateSourceLocations(out.source_locations, b.system_spec.views, b.system_spec.dataset.columns) };
});
// Process 5
route('/api/report/draft', async (b) => ({ report_draft: await P.generateReportDraft(b) }));
route('/api/report/latex', async (b) => ({ report_latex: await P.translateToLatex(b) }));

const dist = path.resolve(import.meta.dirname, '../dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
