import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDesignImages, generateRender, modifyRender } from './processes.js';
import {
  ValidationError,
  validateText,
  validateGenerationSettings,
  validateImageWeight,
  parseImageDataUrl,
  validateRegion,
  sanitizeSvg,
  getViewBox,
} from './validate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    const status = e instanceof ValidationError ? 400 : 502;
    console.error(`[${req.path}]`, e.message);
    res.status(status).json({ error: e.message });
  }
};

// Process 1: keywords_1 + generation_settings_1 -> [model generate]~ -> design_images_1*
app.post(
  '/api/designs',
  handle(async (b) => {
    const keywords = validateText(b.keywords, 'keywords', { max: 500 });
    const generationSettings = validateGenerationSettings(b.generationSettings);
    const designImages = await generateDesignImages({ keywords, generationSettings });
    return { designImages };
  }),
);

// Process 2: reference_image_1 + image_prompt_1 + image_weight_1 -> [model generate]~ -> render_1
app.post(
  '/api/render',
  handle(async (b) => {
    const referenceImage = parseImageDataUrl(b.referenceImage);
    const imagePrompt = validateText(b.imagePrompt, 'image prompt', { max: 1000 });
    const imageWeight = validateImageWeight(b.imageWeight);
    const render = await generateRender({ referenceImage, imagePrompt, imageWeight });
    return { render };
  }),
);

// Process 3: render_1 + region_1 + edit_prompt_1 -> [model modify]~ -> render_1
app.post(
  '/api/edit',
  handle(async (b) => {
    const render = sanitizeSvg(b.render);
    const region = validateRegion(b.region, getViewBox(render));
    const editPrompt = validateText(b.editPrompt, 'edit prompt', { max: 1000 });
    const result = await modifyRender({ render, region, editPrompt });
    return { render: result };
  }),
);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
