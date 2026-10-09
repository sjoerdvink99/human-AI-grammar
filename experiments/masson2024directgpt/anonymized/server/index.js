import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { callModel } from './model.js';
import { SYSTEM_TEXT, SYSTEM_SVG, generateTextPrompt, globalEditPrompt, generateSvgPrompt } from './prompts.js';
import {
  composeSpanPrompt,
  composeMultiSpanPrompt,
  cleanupText,
  numberHeadings,
  cleanModelText,
  sanitizeSvg,
  composeRegionPrompt,
} from '../shared/tools.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));

const str = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error(`Missing ${name}`), { status: 400 });
  return v;
};

/** Validated text model call: rejects empty output. */
async function modelText(prompt) {
  const out = cleanModelText(await callModel({ system: SYSTEM_TEXT, prompt }));
  if (!out.trim()) throw new Error('Model returned empty text');
  return out;
}

/** Validated SVG model call: [model …]~ followed by the [tool modify] sanitiser. One retry on invalid SVG. */
async function modelSvg(prompt) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel({ system: SYSTEM_SVG, prompt });
    try {
      return { raw, svg: sanitizeSvg(raw) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const route = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.message });
  }
};

// ---------- Write mode

// Process 1: (r1) -> [model generate]~ -> (r2_1)
app.post('/api/write/generate', route(async ({ r1 }) => {
  const r2 = await modelText(generateTextPrompt(str(r1, 'r1')));
  return { r2 };
}));

// Process 2: [tool compose] r5, [model modify]~ r6. The splice (second compose) happens on accept in the client.
app.post('/api/write/rewrite-span', route(async ({ r2, r3, r4 }) => {
  str(r2, 'r2');
  str(r4, 'r4');
  if (!r3 || typeof r3.text !== 'string' || !(r3.end > r3.start)) throw Object.assign(new Error('Missing r3 selection'), { status: 400 });
  if (r2.slice(r3.start, r3.end) !== r3.text) throw Object.assign(new Error('Selection does not match document'), { status: 400 });
  const r5 = composeSpanPrompt(r2, r3, r4);
  const r6 = await modelText(r5);
  return { r5, r6 };
}));

// Process 3: [tool compose] r9, [model modify]~ r2_3
app.post('/api/write/edit-spans', route(async ({ r2, r7, r8 }) => {
  str(r2, 'r2');
  str(r7, 'r7');
  if (!Array.isArray(r8) || r8.length === 0) throw Object.assign(new Error('Select at least one passage (r8)'), { status: 400 });
  const r9 = composeMultiSpanPrompt(r2, r7, r8);
  return { r9, r2: await modelText(r9) };
}));

// Process 4: (r2_3 + r10) -> [model modify]~ -> (r2_4)
app.post('/api/write/global-edit', route(async ({ r2, r10 }) => {
  return { r2: await modelText(globalEditPrompt(str(r2, 'r2'), str(r10, 'r10'))) };
}));

// Process 5: [tool modify] -> r2_5 -> [tool modify] -> r2_6
app.post('/api/write/finalize', route(async ({ r2 }) => {
  const r2_5 = cleanupText(str(r2, 'r2'));
  const r2_6 = numberHeadings(r2_5);
  return { r2_5, r2_6 };
}));

// ---------- Draw mode

// Process 6: (r11) -> [model generate]~ -> (r12_1) -> [tool modify] -> (r12_2). Rendering (translate) is client-side.
app.post('/api/draw/generate', route(async ({ r11 }) => {
  const { raw, svg } = await modelSvg(generateSvgPrompt(str(r11, 'r11')));
  return { r12_raw: raw, r12: svg };
}));

// Processes 7, 8, 9: [tool compose] (r16 / r19 / r21) -> [model modify]~ -> r12_n
app.post('/api/draw/edit', route(async ({ r12, regions, instruction }) => {
  str(r12, 'r12');
  str(instruction, 'instruction');
  if (!Array.isArray(regions) || regions.length === 0) throw Object.assign(new Error('Mark at least one region'), { status: 400 });
  const prompt = composeRegionPrompt(r12, regions, instruction);
  const { svg } = await modelSvg(prompt);
  return { prompt, r12: svg };
}));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
