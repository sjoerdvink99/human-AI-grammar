/**
 * tool_1 backend: one endpoint per model-backed transformation. Stateless — the history graph lives
 * in the client. Every model call goes through callModel() (server/model.ts).
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { callModel } from './model.ts';
import * as P from './prompts.ts';
import {
  cleanCode,
  validateSketchCode,
  parseSuggestions,
  parseSemanticMap,
  parseComparison,
} from './parse.ts';
import { extractGlobals, setGlobalValue } from '../src/globals.ts';
import type { SemanticMapping } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// tool_2: p5.js served locally for the sketch iframes.
app.get('/vendor/p5.min.js', (_req, res) => {
  res.sendFile(require.resolve('p5/lib/p5.min.js'));
});

/** A generative code step: call the model, strip fences, validate, retry once with the error. */
async function generateCode(prompt: string, extraCheck?: (code: string) => string | null): Promise<string> {
  let request = prompt;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const code = cleanCode(await callModel(request));
    const error = validateSketchCode(code) ?? extraCheck?.(code) ?? null;
    if (!error) return code;
    lastError = error;
    request = `${prompt}\n\nYour previous answer was rejected: ${error}\nPrevious answer:\n${code}\nFix the problem and return ONLY the corrected complete code.`;
  }
  throw new Error(`Generated code was invalid: ${lastError}`);
}

function str(v: unknown, name: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, `Missing ${name}`);
  return v;
}
function codes(v: unknown): string[] {
  if (!Array.isArray(v) || v.length < 2 || v.some((c) => typeof c !== 'string')) {
    throw new HttpError(400, 'Select at least two sketches');
  }
  return v as string[];
}
class HttpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

type Handler = (body: Record<string, unknown>) => Promise<unknown>;
function route(p: string, handler: Handler) {
  app.post(p, async (req, res) => {
    const t0 = Date.now();
    try {
      res.json(await handler(req.body ?? {}));
      console.log(`${p} ok ${Date.now() - t0}ms`);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      console.error(`${p} failed:`, (e as Error).message);
      res.status(status).json({ error: (e as Error).message });
    }
  });
}

// Process 2 / 13 / 14: [model modify]~ on modification_request
route('/api/modify', async (b) => {
  const code = await generateCode(P.modificationRequest(str(b.code, 'code'), str(b.prompt, 'prompt')));
  return { code };
});

// Process 3: [model generate]~ on autocomplete_request → prompt_suggestions*
route('/api/autocomplete', async (b) => {
  const prompt = str(b.prompt, 'prompt');
  const reply = await callModel(P.autocompleteRequest(str(b.code, 'code'), prompt), {
    tier: 'fast',
    timeoutMs: 60_000,
  });
  return { suggestions: parseSuggestions(reply, prompt) };
});

// Process 4: [model generate]~ → semantic_map ; [tool_1 compose] ; [model generate]~ → parameterized_code
route('/api/semantic', async (b) => {
  const sourceCode = str(b.code, 'code');
  const prompt = str(b.prompt, 'prompt');
  // Regeneration (process 14) may reuse an existing map instead of recomputing it.
  let map: SemanticMapping[] = Array.isArray(b.semanticMap)
    ? parseSemanticMap(JSON.stringify({ mappings: b.semanticMap }))
    : parseSemanticMap(await callModel(P.semanticMapRequest(sourceCode, prompt)));

  const missing = (code: string) => {
    const names = new Set(extractGlobals(code).map((g) => g.name));
    const absent = map.filter((m) => !names.has(m.variable)).map((m) => m.variable);
    return absent.length ? `Missing top-level numeric declarations for: ${absent.join(', ')}` : null;
  };
  let code: string;
  try {
    code = await generateCode(P.semanticGenerationRequest(sourceCode, prompt, map), missing);
  } catch {
    // Fall back: accept code without the full mapping, then keep only mappings that exist in it.
    code = await generateCode(P.semanticGenerationRequest(sourceCode, prompt, map));
  }
  const globals = new Map(extractGlobals(code).map((g) => [g.name, g]));
  map = map.filter((m) => globals.has(m.variable));
  if (map.length === 0) throw new Error('Generated code does not expose any semantic parameter');
  // Make the code agree with the map's default values.
  for (const m of map) code = setGlobalValue(code, m.variable, m.value);
  return { code, semanticMap: map };
});

// Process 10: two model calls — merge_prompt, then merged_code
route('/api/merge', async (b) => {
  const sources = codes(b.codes);
  const names = P.sketchNames(sources.length, b.names);
  const mergePrompt =
    typeof b.mergePrompt === 'string' && b.mergePrompt.trim() // regeneration reuses the instruction
      ? b.mergePrompt
      : (await callModel(P.mergeInstructionRequest(sources, names))).trim().replace(/^"|"$/g, '');
  const code = await generateCode(P.mergeCodeRequest(sources, names, mergePrompt));
  return { code, mergePrompt };
});

// Process 11: [model extract]~ on extraction_request
route('/api/extract', async (b) => {
  const code = await generateCode(P.extractionRequest(str(b.code, 'code'), str(b.prompt, 'prompt')));
  return { code };
});

// Process 12: [model extract]~ on comparison_request → comparison_summary
route('/api/compare', async (b) => {
  const sources = codes(b.codes);
  const reply = await callModel(P.comparisonRequest(sources, P.sketchNames(sources.length, b.names)));
  return { summary: parseComparison(reply) };
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 3000 : 3001));
app.listen(port, () => console.log(`Sketch graph backend on http://localhost:${port}`));
