import express from 'express';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLibrary } from './library.js';
import {
  describeImage, generatePrompts, extractKeywords, renderImage,
  modifyByReference, modifyByInstruction,
} from './steps.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const library = createLibrary(join(root, 'data'));
const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(join(root, 'public')));

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req.body ?? {})); }
  catch (e) { console.error(e); res.status(500).json({ error: String(e.message || e) }); }
};
const need = (cond, msg) => { if (!cond) { const e = new Error(msg); throw e; } };

const publicItem = it => it && ({ id: it.id, url: `/api/images/${it.id}`, prompt: it.prompt, keywords: it.keywords, source: it.source });

// Serve library images (SVG with a restrictive CSP; uploaded rasters decoded from data URL).
app.get('/api/images/:id', (req, res) => {
  const it = library.get(req.params.id);
  if (!it) return res.sendStatus(404);
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  if (it.svg) return res.type('image/svg+xml').send(it.svg);
  const m = it.dataUrl.match(/^data:(image\/[a-z+]+);base64,(.*)$/);
  res.type(m[1]).send(Buffer.from(m[2], 'base64'));
});

// r6: uploaded reference image enters the library
app.post('/api/upload', wrap(async ({ dataUrl }) => {
  need(typeof dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl), 'Upload a PNG, JPEG, WEBP or GIF image');
  need(dataUrl.length < 7_000_000, 'Image too large (max ~5 MB)');
  return publicItem(library.add({ dataUrl, prompt: '', source: 'upload' }));
}));

// model_1 translate~  (process 2: r6 -> r7; process 5: r16 -> r17 with r14 focus)
app.post('/api/translate', wrap(async ({ imageId, focus }) => {
  const it = library.get(imageId);
  need(it, 'Unknown image');
  const dir = mkdtempSync(join(tmpdir(), 'sysx-img-'));
  try {
    let file;
    if (it.svg) { file = join(dir, 'image.svg'); writeFileSync(file, it.svg); }
    else {
      const [, mime, b64] = it.dataUrl.match(/^data:image\/([a-z+]+);base64,(.*)$/);
      file = join(dir, `image.${mime === 'jpeg' ? 'jpg' : mime}`);
      writeFileSync(file, Buffer.from(b64, 'base64'));
    }
    const out = await describeImage({ imagePath: file, focus });
    if (it.source === 'upload' && !it.prompt) library.update(it.id, { prompt: out.description });
    return out;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));

// model_2 generate~  (processes 1, 2, 7)
app.post('/api/generate', wrap(async ({ idea, imageDescription, currentPrompt, settings }) => {
  need(typeof idea === 'string' && idea.trim(), 'Instruction is required');
  return generatePrompts({ idea: idea.trim(), imageDescription, currentPrompt, settings });
}));

// model_3 extract
app.post('/api/extract', wrap(async ({ prompts }) => {
  need(Array.isArray(prompts) && prompts.length, 'prompts required');
  return extractKeywords({ prompts: prompts.map(String) });
}));

// model_4 generate~  (rendered image is added to the library used by the tool step)
app.post('/api/render', wrap(async ({ prompt, keywords }) => {
  need(typeof prompt === 'string' && prompt.trim(), 'prompt required');
  const { svg } = await renderImage({ prompt, keywords });
  return publicItem(library.add({ svg, prompt, keywords: Array.isArray(keywords) ? keywords : [] }));
}));

// tool execute  (process 4: r14 -> r15*)
app.post('/api/retrieve', wrap(async ({ keyword, excludeId }) => {
  need(typeof keyword === 'string' && keyword.trim(), 'keyword required');
  return { images: library.retrieve(keyword, { excludeId }).map(it => ({ ...publicItem(it), score: it.score })) };
}));

// model_5 modify~  (process 5)
app.post('/api/modify/reference', wrap(async ({ prompt, keyword, description, settings }) => {
  need(prompt && keyword && description, 'prompt, keyword and description required');
  return modifyByReference({ prompt, keyword, description, settings });
}));

// model_6 modify~  (process 6)
app.post('/api/modify/instruction', wrap(async ({ prompt, instruction, settings }) => {
  need(prompt && typeof instruction === 'string' && instruction.trim(), 'prompt and instruction required');
  return modifyByInstruction({ prompt, instruction: instruction.trim(), settings });
}));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
