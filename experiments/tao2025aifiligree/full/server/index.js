import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPT_LIBRARY } from './promptLibrary.js';
import {
  SIZE_PRESETS,
  MAX_COUNT,
  ValidationError,
  validateText,
  validateGenerationSettings,
  validateImageWeight,
  validateReferenceImage,
  validateRegion,
  validateRenderSize,
} from './validate.js';
import { generateDesigns, generateRender, redrawRegion } from './generators.js';
import { sanitizeSvg } from './svg.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(root, 'public')));

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    const status = e instanceof ValidationError ? 400 : 502;
    if (status === 502) console.error(e);
    res.status(status).json({ error: e.message });
  }
};

app.get('/api/config', (_req, res) => res.json({ library: PROMPT_LIBRARY, sizes: SIZE_PRESETS, maxCount: MAX_COUNT }));

// Process 1 — T2I Divergence: keywords_1 + generation_settings_1 → design_images_1*
app.post(
  '/api/t2i',
  wrap(async (b) => {
    const keywords = validateText(b.keywords, 'Keywords');
    const settings = validateGenerationSettings(b.generation_settings);
    return generateDesigns(keywords, settings);
  })
);

// Process 2 — I2I Iteration: reference_image_1 + image_prompt_1 + image_weight_1 → render_1
app.post(
  '/api/i2i',
  wrap(async (b) => {
    const reference = validateReferenceImage(b.reference_image);
    const imagePrompt = validateText(b.image_prompt, 'Text description');
    const imageWeight = validateImageWeight(b.image_weight);
    const { width, height } = validateRenderSize(b.width, b.height);
    const svg = await generateRender({ reference, imagePrompt, imageWeight, width, height });
    return { render: { svg, width, height } };
  })
);

// Process 3 — Local Re-drawing: render_1 + region_1 + edit_prompt_1 → render_1 (updated)
app.post(
  '/api/redraw',
  wrap(async (b) => {
    const { width, height } = validateRenderSize(b.render?.width, b.render?.height);
    const renderSvg = sanitizeSvg(String(b.render?.svg || ''));
    if (!/^<svg\b[\s\S]*<\/svg>$/i.test(renderSvg.trim())) throw new ValidationError('Invalid render');
    const region = validateRegion(b.region, width, height);
    const editPrompt = validateText(b.edit_prompt, 'Edit keywords');
    const tag = Number.isInteger(b.version) ? b.version : Date.now();
    const svg = await redrawRegion({ renderSvg: renderSvg.trim(), region, editPrompt, width, height, tag });
    return { render: { svg, width, height } };
  })
);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Filigree studio on http://localhost:${port}`));
