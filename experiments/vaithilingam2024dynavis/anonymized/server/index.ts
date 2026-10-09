import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChartSpec, DataSummary, Dataset, StepTrace, Validation, WidgetEvent } from '../shared/types.js';
import { profileDataset } from './tools/profile.js';
import { extractEditContext, validateSpec } from './tools/validate.js';
import { sanitizeWidgets } from './tools/sanitize.js';
import { runHandler } from './tools/sandbox.js';
import { runChartProcess } from './chart.js';
import {
  expandSummary, generateWidgetsAfterEdit, generateWidgetsOnRequest, modifySpec,
} from './steps.js';

const app = express();
app.use(express.json({ limit: '50mb' }));

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (p: string, fn: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

/** Process 1 (and the first half of process 3): r1 -> [tool_1 extract] -> r2_1 -> [model expand]~ -> r2_2 */
route('/api/summary', async ({ dataset }: { dataset: Dataset }) => {
  const profile = profileDataset(dataset); // r2_1
  const summary = await expandSummary(dataset, profile); // r2_2
  return { profile, summary };
});

/**
 * Process 2: r3 -> [model generate]~ -> r4_1 -> [tool_2 evaluate] -> r5_1   (then tool_4 translate in the browser)
 * Process 6 (when r5_1 is invalid): [tool_2 extract] -> r17 -> [model modify]~ -> r18 -> [tool_2 evaluate] -> r19
 * Process 7 (when r19 is invalid): [model generate]~ -> r20 -> [tool_2 evaluate] -> r21
 */
route('/api/chart', ({ dataset, summary, query }: { dataset: Dataset; summary: DataSummary; query: string }) =>
  runChartProcess(dataset, summary, query),
);

/** tool_2 evaluate on its own (used by the spec editor and after project load) */
route('/api/validate', ({ spec, columns }: { spec: ChartSpec; columns: string[] }) => validateSpec(spec, columns));

/**
 * Process 4: r8 -> [tool_2 extract] -> r9 -> [model modify]~ -> r4_2 -> [tool_2 evaluate] -> r5_2
 *            -> [model generate]~ -> r10_1 + r11_1 -> [tool_3 modify] -> r10_2 + r11_2
 */
route('/api/edit', async ({ dataset, summary, spec, instruction }: { dataset: Dataset; summary: DataSummary; spec: ChartSpec; instruction: string }) => {
  if (!instruction?.trim()) throw new Error('Empty instruction');
  const context = extractEditContext(instruction, spec, summary); // r9
  const edited = await modifySpec(summary, spec, context, instruction); // r4_2
  const validation: Validation = validateSpec(edited, dataset.columns); // r5_2
  const raw = await generateWidgetsAfterEdit(summary, edited, context, instruction, validation); // r10_1 + r11_1
  const bundle = sanitizeWidgets(raw.widgets, raw.handler); // r10_2 + r11_2
  return { context, spec: edited, validation, bundle };
});

/**
 * Process 5: r13 -> [tool_2 extract] -> r9 -> [model generate]~ -> r14_1 + r15_1 -> [tool_3 modify] -> r14_2 + r15_2
 */
route('/api/widgets', async ({ summary, spec, request }: { summary: DataSummary; spec: ChartSpec; request: string }) => {
  if (!request?.trim()) throw new Error('Empty request');
  const context = extractEditContext(request, spec, summary); // r9
  const raw = await generateWidgetsOnRequest(summary, spec, context, request); // r14_1 + r15_1
  const bundle = sanitizeWidgets(raw.widgets, raw.handler); // r14_2 + r15_2
  return { context, bundle };
});

/** Processes 8–11: [tool_5 execute] handler (r11 / r15) on a widget event (r22 / r23 / r25) */
route('/api/execute', ({ handler, spec, event, dataset, pipeline = [] }: { handler: string; spec: ChartSpec; event: WidgetEvent; dataset: Dataset; pipeline?: ChartSpec[] }) => {
  const result = runHandler(handler, spec, event, dataset);
  // validate as the browser will render it: pipeline transforms first, then the spec's own
  const own = ((result.spec as { transform?: unknown[] }).transform ?? []) as unknown[];
  const asRendered = { ...result.spec, transform: [...pipeline, ...(result.transforms ?? []), ...own] };
  if (!asRendered.transform.length) delete (asRendered as { transform?: unknown }).transform;
  const validation = validateSpec(asRendered, dataset.columns);
  return { ...result, validation };
});

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(here, '..', 'dist');
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
