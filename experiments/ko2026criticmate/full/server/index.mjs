// System X server: one endpoint per model transformation in the design.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './llm.mjs';
import * as P from './prompts.mjs';
import * as V from './schemas.mjs';
import { DEFAULT_GUIDELINES } from './defaults.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

function need(body, keys) {
  for (const k of keys) {
    const v = body[k];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0 && !k.endsWith('_gaps'))) {
      const e = new Error(`missing ${k}`); e.status = 400; throw e;
    }
  }
}

const route = (p, keys, handler) => app.post(p, async (req, res) => {
  try {
    need(req.body, keys);
    const t0 = Date.now();
    const result = await handler(req.body);
    res.json({ ...result, ms: Date.now() - t0 });
  } catch (e) {
    console.error(p, e.message);
    res.status(e.status || 502).json({ error: e.message });
  }
});

app.get('/api/default-guidelines', (_req, res) => res.json({ default_guidelines: DEFAULT_GUIDELINES }));

// 1. [model_1 extract] (screenshot_1 + task_1) -> sections_1
route('/api/sections', ['screenshot', 'task'], async ({ screenshot, task }) => {
  const out = await callModel({ role: 'model_1', image: screenshot, prompt: P.extractSectionsPrompt({ task }), schema: V.SCHEMAS.sections });
  const { items, warnings } = V.validateSections(out);
  return { sections: items, warnings };
});

// 3. [model_1 extract] (screenshot_1 + task_1 + sections_2) -> components_1
route('/api/components', ['screenshot', 'task', 'sections'], async ({ screenshot, task, sections }) => {
  const out = await callModel({ role: 'model_1', image: screenshot, prompt: P.extractComponentsPrompt({ task, sections }), schema: V.SCHEMAS.components });
  const { items, warnings } = V.validateComponents(out, sections);
  return { components: items, warnings };
});

// 5. [model_1 generate]~ (+ components_2) -> component_analyses_1
route('/api/component-analyses', ['screenshot', 'task', 'sections', 'components'], async ({ screenshot, task, sections, components }) => {
  const out = await callModel({ role: 'model_1', image: screenshot, prompt: P.generateComponentAnalysesPrompt({ task, sections, components }), schema: V.SCHEMAS.component_analyses });
  const { items, warnings } = V.validateComponentAnalyses(out, components);
  return { component_analyses: items, warnings };
});

// 7. [model_1 compose]~ (+ component_analyses_2) -> section_analyses_1
route('/api/section-analyses', ['screenshot', 'task', 'sections', 'components', 'component_analyses'], async (b) => {
  const out = await callModel({ role: 'model_1', image: b.screenshot, prompt: P.composeSectionAnalysesPrompt(b), schema: V.SCHEMAS.section_analyses });
  const names = Object.fromEntries(b.sections.map((s) => [s.id, s.name]));
  const { items, warnings } = V.validateSectionAnalyses(out, b.sections.map((s) => s.id), names);
  return { section_analyses: items, warnings };
});

// 10. [model_2 compose]~ (+ default_guidelines_1 + priorities_1) -> guidelines_1
route('/api/guidelines', ['screenshot', 'task', 'component_analyses', 'section_analyses', 'priorities'], async (b) => {
  const default_guidelines = b.default_guidelines?.length ? b.default_guidelines : DEFAULT_GUIDELINES;
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.composeGuidelinesPrompt({ ...b, default_guidelines }), schema: V.SCHEMAS.guidelines });
  const { items, warnings } = V.validateGuidelines(out);
  return { guidelines: items, warnings };
});

// 12. [model_2 modify]~ (+ guideline_notes_1) -> guidelines_1 (loop)
route('/api/guidelines/revise', ['screenshot', 'task', 'section_analyses', 'guidelines', 'guideline_notes'], async (b) => {
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.reviseGuidelinesPrompt(b), schema: V.SCHEMAS.guidelines });
  const { items, warnings } = V.validateGuidelines(out);
  return { guidelines: items, warnings };
});

// 13. [model_2 evaluate]~ -> section_gaps_1
route('/api/section-gaps', ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines'], async (b) => {
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.evaluateSectionsPrompt(b), schema: V.SCHEMAS.section_gaps });
  const { items, warnings } = V.validateSectionGaps(out, b.section_analyses.map((s) => s.section_id), b.guidelines.map((g) => g.id));
  return { section_gaps: items, warnings };
});

// 15. [model_2 evaluate]~ (+ section_gaps_2) -> component_gaps_1
route('/api/component-gaps', ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps'], async (b) => {
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.evaluateComponentsPrompt(b), schema: V.SCHEMAS.component_gaps });
  const { items, warnings } = V.validateComponentGaps(out, b.component_analyses.map((c) => c.component_id), b.guidelines.map((g) => g.id));
  return { component_gaps: items, warnings };
});

// 17. [model_2 compose]~ -> root_causes_1
route('/api/root-causes', ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps', 'component_gaps'], async (b) => {
  const gapIds = [...b.section_gaps, ...b.component_gaps].map((g) => g.id);
  if (gapIds.length === 0) { const e = new Error('there are no gaps to group'); e.status = 400; throw e; }
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.composeRootCausesPrompt(b), schema: V.SCHEMAS.root_causes });
  const { items, warnings } = V.validateRootCauses(out, gapIds);
  return { root_causes: items, warnings };
});

// 18. [model_2 generate]~ -> critiques_1
route('/api/critiques', ['screenshot', 'task', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps', 'component_gaps', 'root_causes'], async (b) => {
  const out = await callModel({ role: 'model_2', image: b.screenshot, prompt: P.generateCritiquesPrompt(b), schema: V.SCHEMAS.critiques });
  const { items, warnings } = V.validateCritiques(out, b.root_causes, b.guidelines);
  return { critiques: items, warnings };
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
