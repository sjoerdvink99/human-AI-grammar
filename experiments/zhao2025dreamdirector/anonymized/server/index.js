import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as ops from './operations.js';
import { THEMES, REACTIONS, ValidationError, validateThemes } from './schemas.js';

const app = express();
app.use(express.json({ limit: '5mb' }));
const root = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(root, '..', 'public')));

const need = (v, name) => {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) throw new ValidationError(`missing ${name}`);
  return v;
};
const img = (v, name) => {
  need(v, name);
  if (typeof v.svg !== 'string') throw new ValidationError(`${name} must be an image`);
  return { svg: v.svg, alt: String(v.alt || '') };
};

const route = (url, handler) => app.post(url, async (req, res) => {
  const t0 = Date.now();
  try {
    const out = await handler(req.body || {});
    console.log(`${url} ok ${Date.now() - t0}ms`);
    res.json(out);
  } catch (e) {
    console.error(`${url} failed: ${e.message}`);
    res.status(e instanceof ValidationError ? 422 : 502).json({ error: e.message });
  }
});

app.get('/api/config', (_req, res) => res.json({ themes: THEMES, reactions: REACTIONS }));

// Process 1
route('/api/adapt', (b) => ops.adaptSource({ sourceText: need(b.sourceText, 'sourceText (r1)') }));
route('/api/extract', (b) => ops.extractElements({ storySeed: need(b.storySeed, 'storySeed (r2)') }));
// Process 2
route('/api/ideas', (b) => ops.generateIdeas({
  storySeed: need(b.storySeed, 'storySeed (r2)'),
  pickedElements: need(b.pickedElements, 'pickedElements (r4)'),
  themes: validateThemes(b.themes || []),
  hero: need(b.hero, 'hero (r6)'),
  setting: need(b.setting, 'setting (r7)'),
}));
route('/api/outline', (b) => ops.generateOutline({
  storySeed: need(b.storySeed, 'storySeed (r2)'),
  themes: validateThemes(b.themes || []),
  pickedIdeas: need(b.pickedIdeas, 'pickedIdeas (r9)'),
  direction: need(b.direction, 'direction (r10)'),
}));
route('/api/image-prompt', (b) => ops.expandImagePrompt({
  storySeed: need(b.storySeed, 'storySeed (r2)'),
  themes: validateThemes(b.themes || []),
  direction: need(b.direction, 'direction (r10)'),
  outline: need(b.outline, 'outline (r11)'),
}));
route('/api/illustrate', (b) => ops.illustrate({
  imagePrompt: need(b.imagePrompt, 'imagePrompt'),
  variation: Number(b.variation) || 0,
}));
// Process 3
route('/api/revise-prompt', (b) => ops.reviseImagePrompt({
  imagePrompt: need(b.imagePrompt, 'imagePrompt (r12)'),
  images: need(b.images, 'images (r13)').map((x, i) => img(x, `images[${i}]`)),
  feedback: need(b.feedback, 'feedback (r14)'),
}));
// Process 4
route('/api/story', (b) => ops.writeStory({
  chosenImage: img(b.chosenImage, 'chosenImage (r15)'),
  storySeed: need(b.storySeed, 'storySeed (r2)'),
  themes: validateThemes(b.themes || []),
  direction: need(b.direction, 'direction (r10)'),
  outline: need(b.outline, 'outline (r11)'),
}));
// Process 5
route('/api/pages', (b) => ops.decomposePages({ story: need(b.story, 'story (r16)') }));
route('/api/page-prompts', (b) => ops.expandPagePrompts({ pages: need(b.pages, 'pages (r20)') }));

export default app;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`Storynest on http://localhost:${port}${process.env.MOCK_MODEL ? ' (mock model)' : ''}`));
}
