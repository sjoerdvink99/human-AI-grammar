import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { callModel } from './llm.js';
import { runCode, type ExecItem } from './execute.js';
import { buildExtractPrompt, buildScorePrompt, EXTRACT_SCHEMA, EXTRACT_SYSTEM, SCORE_SCHEMA, SCORE_SYSTEM, validateExtract, validateScore } from './prompts.js';

const app = express();
app.use(express.json({ limit: '5mb' }));

/** [model_1 generate]~ : one request (r5/r14/r19/r31/r51/r60/r66 item) → one response text */
app.post('/api/generate', async (req, res) => {
  const { prompt, system, model } = req.body ?? {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'prompt is required' });
  try {
    const r = await callModel({ prompt, system, model });
    res.json({ text: r.text, model: r.model, costUsd: r.costUsd });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

/** [model_2 evaluate] (P7): r40 request → r41 numeric score */
app.post('/api/score', async (req, res) => {
  const { criteria, min = 1, max = 10, prompt, response, model } = req.body ?? {};
  if (!criteria || typeof response !== 'string') return res.status(400).json({ error: 'criteria and response required' });
  try {
    const r = await callModel({
      system: SCORE_SYSTEM,
      prompt: buildScorePrompt({ criteria, min, max, prompt: prompt ?? '', response }),
      model,
      jsonSchema: SCORE_SCHEMA(min, max),
    });
    res.json(validateScore(r.json ?? safeParse(r.text), min, max));
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

/** [model_2 extract] (P8): r45 request → r46 numeric value */
app.post('/api/extract', async (req, res) => {
  const { instruction, response, model } = req.body ?? {};
  if (!instruction || typeof response !== 'string') return res.status(400).json({ error: 'instruction and response required' });
  try {
    const r = await callModel({
      system: EXTRACT_SYSTEM,
      prompt: buildExtractPrompt({ instruction, response }),
      model,
      jsonSchema: EXTRACT_SCHEMA,
    });
    res.json(validateExtract(r.json ?? safeParse(r.text)));
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

/** [tool execute] (P5): r25 code over r7 records → r26 numbers */
app.post('/api/execute', async (req, res) => {
  const { language, code, items } = req.body ?? {};
  if (typeof code !== 'string' || !Array.isArray(items)) return res.status(400).json({ error: 'code and items required' });
  res.json({ results: await runCode(language === 'python' ? 'python' : 'javascript', code, items as ExecItem[]) });
});

function safeParse(s: string) {
  try {
    return JSON.parse(s.replace(/^```(json)?|```$/g, '').trim());
  } catch {
    return undefined;
  }
}

const dist = path.resolve('dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
