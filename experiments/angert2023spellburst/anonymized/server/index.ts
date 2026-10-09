// Backend: one endpoint per model operation in design.json. Tools that need no model run in the browser.
import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { callModel, extractJson, type ModelPrompt } from './model';
import * as P from './prompts';
import { validateSpec, pretty } from '../src/lib/spec';
import { instantiate, defaultValues, sanitizeWidgets, placeholdersIn } from '../src/lib/widgets';
import type { GraphContextNode } from '../src/lib/types';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/data', express.static(path.join(root, 'node_modules/vega-datasets/data')));

type SourceCode = { id: string; label: string; code: string };

/** A model call whose output must be a valid Vega-Lite spec. Retries once, feeding back the error. */
async function generateSpec(prompt: ModelPrompt, check: (code: string) => void = validateSpec): Promise<string> {
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : { ...prompt, user: `${prompt.user}\n\nYour previous answer was rejected: ${lastError}\nFix it and answer again.` };
    const reply = await callModel(p);
    try {
      const code = pretty(extractJson(reply));
      check(code);
      return code;
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  throw new Error(`Model output was not a valid chart: ${lastError}`);
}

function handle(fn: (body: any) => Promise<unknown>) {
  return async (req: express.Request, res: express.Response) => {
    const started = Date.now();
    try {
      const result = await fn(req.body ?? {});
      console.log(`${req.path} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      res.json(result);
    } catch (e) {
      console.error(`${req.path} failed:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  };
}

function requireText(v: unknown, name: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Missing ${name}`);
  return v;
}

// P2, P13, P14 — [model modify]~
app.post('/api/modify', handle(async (b) => {
  const code = requireText(b.code, 'code');
  const instruction = requireText(b.instruction, 'instruction');
  return { code: await generateSpec(P.modifyPrompt(code, instruction)) };
}));

// P3 — [model generate]~ → (r10: instruction language)*
app.post('/api/suggest', handle(async (b) => {
  const code = requireText(b.code, 'code');
  const reply = extractJson(await callModel(P.suggestPrompt(code, String(b.instruction ?? '')))) as { suggestions?: unknown };
  const suggestions = (Array.isArray(reply?.suggestions) ? reply.suggestions : [])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .slice(0, 6);
  if (!suggestions.length) throw new Error('Model returned no suggestions');
  return { suggestions };
}));

// P4 — [model generate]~ r12, then [model generate]~ r14
app.post('/api/widgets', handle(async (b) => {
  const code = requireText(b.code, 'code');
  const instruction = String(b.instruction ?? '');
  const graph = (b.graph ?? []) as GraphContextNode[];
  let widgets;
  let lastErr = '';
  for (let i = 0; i < 2 && !widgets; i++) {
    try {
      widgets = sanitizeWidgets(extractJson(await callModel(P.widgetDesignPrompt(code, instruction, graph))));
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  if (!widgets) throw new Error(`Could not design widgets: ${lastErr}`);
  const template = await generateSpec(P.widgetTemplatePrompt(code, instruction, widgets), (t) => {
    const used = placeholdersIn(t);
    if (used.length === 0) throw new Error('Template contains no {{placeholders}}');
    validateSpec(instantiate(t, defaultValues(widgets!)));
  });
  // Keep only widgets the template actually uses.
  const used = new Set(placeholdersIn(template));
  return { widgets: widgets.filter((w) => used.has(w.name)), template };
}));

// P10 — [model generate]~ r28, then [model generate]~ r29
app.post('/api/blend', handle(async (b) => {
  const codes = b.codes as SourceCode[];
  if (!Array.isArray(codes) || codes.length < 2) throw new Error('Select at least two charts');
  const graph = (b.graph ?? []) as GraphContextNode[];
  const r = extractJson(await callModel(P.blendInstructionPrompt(codes, graph))) as { instruction?: unknown };
  const instruction = requireText(r?.instruction, 'blend instruction from model');
  const code = await generateSpec(P.blendCodePrompt(codes, instruction));
  return { instruction, code };
}));

// P11 — [model extract]~ r35
app.post('/api/extract', handle(async (b) => {
  const code = requireText(b.code, 'code');
  const instruction = requireText(b.instruction, 'instruction');
  return { code: await generateSpec(P.extractPrompt(code, instruction)) };
}));

// P12 — [model extract]~ r40
app.post('/api/compare', handle(async (b) => {
  const codes = b.codes as SourceCode[];
  if (!Array.isArray(codes) || codes.length < 2) throw new Error('Select at least two charts');
  const ids = new Set(codes.map((c) => c.id));
  const r = extractJson(await callModel(P.comparePrompt(codes))) as { summary?: unknown; points?: unknown };
  const points = (Array.isArray(r?.points) ? r.points : [])
    .map((p: any) => ({
      text: String(p?.text ?? '').trim(),
      nodeIds: (Array.isArray(p?.nodeIds) ? p.nodeIds : []).map(String).filter((id: string) => ids.has(id)),
    }))
    .filter((p) => p.text && p.nodeIds.length > 0);
  if (!points.length) throw new Error('Model returned no usable comparison points');
  return { summary: String(r?.summary ?? ''), points };
}));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Production: serve the built client.
const dist = path.join(root, 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));

