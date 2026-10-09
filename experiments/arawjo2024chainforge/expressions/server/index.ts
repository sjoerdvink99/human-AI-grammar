import express from 'express';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { callModel } from './llm.js';
import {
  ChatMessage,
  EXTRACTOR_SYSTEM,
  GENERATION_SYSTEM,
  SCORER_SYSTEM,
  extractionPrompt,
  generationPrompt,
  parseNumberJson,
  scoringPrompt,
} from './prompts.js';
import { executeEvaluationCode } from './execute.js';

const app = express();
app.use(express.json({ limit: '20mb' }));

// In-memory cache of generations so that re-running an edited flow (the process-1 loop)
// only queries prompts that changed. Keyed by model + system + history + prompt + sample index.
const cache = new Map<string, string>();
const key = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// model_1 generate~
app.post('/api/generate', async (req, res) => {
  const { prompt, model, sampleIndex = 0, history, system, fresh } = req.body as {
    prompt: string;
    model: string;
    sampleIndex?: number;
    history?: ChatMessage[];
    system?: string;
    fresh?: boolean;
  };
  if (typeof prompt !== 'string' || !model) return res.status(400).json({ error: 'prompt and model required' });
  const k = key('gen', model, system ?? '', history ?? [], prompt, sampleIndex);
  if (!fresh && cache.has(k)) return res.json({ text: cache.get(k), cached: true });
  try {
    const out = await callModel({
      model,
      prompt: generationPrompt(prompt, history),
      system: system?.trim() ? system : GENERATION_SYSTEM,
    });
    cache.set(k, out.text);
    res.json({ text: out.text, cached: false });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// model_2 evaluate (mode=score) and model_2 extract (mode=extract)
app.post('/api/score', async (req, res) => {
  const { mode, instruction, response, context, model, min = 1, max = 10 } = req.body as {
    mode: 'score' | 'extract';
    instruction: string;
    response: string;
    context?: string;
    model: string;
    min?: number;
    max?: number;
  };
  const k = key('score', mode, model, instruction, response, context ?? '', min, max);
  if (cache.has(k)) return res.json(JSON.parse(cache.get(k)!));
  try {
    let value: number | null = null;
    let raw = '';
    // Validate generative output; retry once if the reply cannot be parsed or is out of range.
    for (let attempt = 0; attempt < 2 && value === null; attempt++) {
      if (mode === 'score') {
        raw = (await callModel({ model, system: SCORER_SYSTEM, prompt: scoringPrompt(instruction, response, context ?? '', min, max) })).text;
        value = parseNumberJson(raw, 'score', min, max);
      } else {
        raw = (await callModel({ model, system: EXTRACTOR_SYSTEM, prompt: extractionPrompt(instruction, response) })).text;
        value = parseNumberJson(raw, 'value');
        if (value === null && /"value"\s*:\s*null/.test(raw)) break; // explicitly absent
      }
    }
    const result = { value, raw };
    cache.set(k, JSON.stringify(result));
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// tool execute
app.post('/api/execute', (req, res) => {
  const { code, responses } = req.body;
  if (typeof code !== 'string' || !Array.isArray(responses)) return res.status(400).json({ error: 'code and responses required' });
  res.json(executeEvaluationCode(code, responses));
});

app.post('/api/cache/clear', (_req, res) => {
  cache.clear();
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
