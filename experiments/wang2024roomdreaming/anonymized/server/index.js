import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createSession, getSession, save, publicSession, UPLOAD_DIR } from './state.js';
import {
  extractLayout, extractRegions, expandBrief, composePrompts, generateImages, candidateKeywords, mergeSelection,
} from './pipeline.js';
import { validateBrief, validateSettings, validateKeywords, validateSelection } from './schemas.js';

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.resolve('public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const busy = (s) => !['idle', 'ready', 'error'].includes(s.status.stage);
const setStage = (s, stage, extra = {}) => { s.status = { stage, ...extra }; save(s); };

// ---------------------------------------------------------------- process 1: upload r1, extract r2 and r3
async function runProcess1(s) {
  try {
    setStage(s, 'extracting-layout');                       // [model_1 extract]
    s.layout = await extractLayout(s.referenceImage);
    setStage(s, 'extracting-regions');                      // [model_2 extract]
    s.regions = await extractRegions(s.referenceImage, s.layout);
    setStage(s, 'ready');
  } catch (e) {
    setStage(s, 'error', { error: e.message });
  }
}

app.post('/api/session', (req, res) => {
  const { imageDataUrl, width, height } = req.body || {};
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(imageDataUrl || '');
  if (!m) return res.status(400).json({ error: 'Upload a PNG, JPEG, WebP or GIF image.' });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = `${crypto.randomUUID()}.${ext}`;
  const file = path.join(UPLOAD_DIR, name);
  fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
  const s = createSession({ path: file, url: `/uploads/${name}`, width: Number(width) || 0, height: Number(height) || 0 });
  runProcess1(s);
  res.json(publicSession(s));
});

app.get('/api/session/:id', (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  res.json(publicSession(s));
});

app.post('/api/session/:id/retry-extract', (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (busy(s)) return res.status(409).json({ error: 'busy' });
  runProcess1(s);
  res.json(publicSession(s));
});

// ---------------------------------------------------------------- process 2 (and the loop of process 3)
async function runGeneration(s, round) {
  try {
    setStage(s, 'expanding');                               // [model_3 expand]~
    // r1 is only in the state for the first round (process 2); the loop in process 3 expands without it.
    round.expansions = await expandBrief({
      referenceImage: round.n === 1 ? s.referenceImage : null,
      layout: s.layout, regions: s.regions,
      brief: round.brief, settings: round.settings, keywords: round.keywords,
    });
    round.prompts = composePrompts({                        // [tool compose]
      expansions: round.expansions, brief: round.brief, settings: round.settings, keywords: round.keywords,
    });
    round.images = round.prompts.map((_, i) => ({ id: `${round.n}-${i}`, promptIndex: i, status: 'pending' }));
    setStage(s, 'generating');                              // [model_4 generate]~
    const aspect = s.referenceImage.width && s.referenceImage.height ? s.referenceImage.width / s.referenceImage.height : 1;
    await generateImages(
      { layout: s.layout, regions: s.regions, prompts: round.prompts, settings: round.settings, aspect },
      (i, r) => {
        Object.assign(round.images[i], r.svg ? { status: 'done', svg: r.svg } : { status: 'error', error: r.error });
        round.images[i].candidateKeywords = candidateKeywords(round.expansions[i]);
        save(s);
      },
    );
    setStage(s, 'ready');
  } catch (e) {
    setStage(s, 'error', { error: e.message });
  }
}

app.post('/api/session/:id/generate', (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (busy(s)) return res.status(409).json({ error: 'A step is still running.' });
  if (!s.layout || !s.regions) return res.status(409).json({ error: 'Structure extraction has not finished.' });
  try {
    s.brief = validateBrief(req.body.brief);                // r4
    s.settings = validateSettings(req.body.settings);       // r5
    s.keywords = validateKeywords(req.body.keywords);       // r6
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const round = {
    n: s.rounds.length + 1,
    brief: s.brief, settings: s.settings, keywords: [...s.keywords],
    expansions: [], prompts: [], images: [],
    createdAt: new Date().toISOString(),
  };
  s.rounds.push(round);
  s.selection = null;
  runGeneration(s, round);
  res.json(publicSession(s));
});

// ---------------------------------------------------------------- process 3: [human select] -> r10, [tool expand] -> r6_2
app.post('/api/session/:id/select', (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  try {
    const latest = s.rounds[s.rounds.length - 1];
    s.selection = validateSelection(req.body, latest);                 // r10
    s.keywords = mergeSelection(validateKeywords(req.body.currentKeywords ?? s.keywords), s.selection); // r6_2
    save(s);
    res.json(publicSession(s));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
