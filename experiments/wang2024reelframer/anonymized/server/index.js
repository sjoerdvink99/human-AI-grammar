import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as steps from './steps.js';
import { composeStoryPrompt, composeAssetPrompts, composePagePrompts, composeStorybook } from './tools.js';
import { validatePlan, validateVisualDesign, validateStory, ValidationError } from './schemas.js';

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(root, '..', 'public')));

const route = (p, handler) =>
  app.post(p, async (req, res) => {
    const t0 = Date.now();
    try {
      const out = await handler(req.body || {});
      console.log(`${p} ok ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      res.json(out);
    } catch (e) {
      console.error(`${p} failed:`, e.message);
      res.status(e instanceof ValidationError ? 422 : 500).json({ error: e.message });
    }
  });

// ---- Process 1 ----
route('/api/extract', async ({ source }) => {
  if (typeof source !== 'string' || source.trim().length < 50) throw new ValidationError('Paste at least a paragraph of learning material.');
  return { concepts: await steps.extractConcepts({ source: source.slice(0, 30000) }) };
});
route('/api/plan', async ({ source, concepts, focus }) => ({ plan: await steps.generatePlan({ source, concepts, focus }) }));
route('/api/story', async ({ plan }) => {
  const p = validatePlan(plan);                  // r4_2 as edited by the human
  const storyPrompt = composeStoryPrompt(p);     // P1.5 [tool compose] → r5
  const story = await steps.generateStory({ storyPrompt }); // P1.6 → r6_1
  return { storyPrompt, story };
});
route('/api/match', async ({ plan, story }) => ({
  matches: await steps.matchStory({ plan: validatePlan(plan), story: validateStory(story) }),
}));

// ---- Process 2 ----
route('/api/visual-design', async ({ plan, story }) => ({
  design: await steps.generateVisualDesign({ plan: validatePlan(plan), story: validateStory(story) }),
}));
route('/api/assets', async ({ design }) => {
  const d = validateVisualDesign(design);        // r9 (possibly edited → r9_2)
  const assetPrompts = composeAssetPrompts(d);    // P2.2 [tool compose] → r10*
  const { characterImages, settingImages } = await steps.generateAssets({ assetPrompts }); // P2.3 → r11*, r12*
  return { design: d, assetPrompts, characterImages, settingImages };
});
route('/api/regenerate-image', async ({ prompt, kind }) => {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new ValidationError('prompt required');
  return { svg: await steps.regenerateOne({ prompt, kind }) };
});

// ---- Process 3 ----
route('/api/pages', async ({ story, design, characterImages, settingImages }) => ({
  pages: await steps.generatePages({
    story: validateStory(story), design: validateVisualDesign(design),
    characterImages: characterImages || [], settingImages: settingImages || [],
  }),
}));
route('/api/page-images', async ({ pages, design }) => {
  const pagePrompts = composePagePrompts(pages, validateVisualDesign(design)); // P3.2 → r14*
  const pageImages = await steps.generatePageImages({ pagePrompts });         // P3.3 → r15*
  return { pagePrompts, pageImages };
});
route('/api/storybook', async ({ title, pages, pageImages }) => ({
  html: composeStorybook({ title: title || 'My storybook', pages, pageImages }), // P3.4 → r16
}));

const port = Number(process.env.PORT) || 5173;
app.listen(port, () => console.log(`Storybook studio on http://localhost:${port}`));
