// @ts-check
import express from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractSegmentation, extractDepth, expandDirections, generateDesign } from './pipeline.js';
import { DEFAULT_CONTROLS, validateControls, expandPreferred, composeImagePrompts } from './tools.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 5173);

/**
 * Application state for one room project. Names follow the design identifiers.
 * Versioned representations (requirements, controls, preferred_prompts) keep earlier versions.
 */
const projects = new Map();

function newProject(roomImage) {
  return {
    id: roomImage.id,
    room_image: roomImage,
    segmentation_map: null,
    depth_map: null,
    analysis: { status: 'pending', step: '', error: '' },
    requirements: [''],                     // requirements_1, requirements_2, …
    controls: [{ ...DEFAULT_CONTROLS }],    // controls_1, controls_2, …
    preferred_prompts: [],                  // current version
    preferred_prompts_versions: 1,
    liked_bookmarked: {},                   // designId -> {liked, bookmarked}
    rounds: [],                             // each round: new_directions, image_prompts, designs
    busy: false,
  };
}
const latest = (arr) => arr[arr.length - 1];
const allDesigns = (p) => p.rounds.flatMap((r) => r.designs);

// ---- Process 1: Analyze room image -------------------------------------------
async function analyzeRoom(p) {
  p.analysis = { status: 'running', step: 'model_1 extract: segmenting room elements', error: '' };
  try {
    p.segmentation_map = await extractSegmentation(p.room_image);
    p.analysis.step = 'model_2 extract: estimating depth';
    p.depth_map = await extractDepth(p.room_image, p.segmentation_map);
    p.analysis = { status: 'done', step: '', error: '' };
  } catch (e) {
    p.analysis = { status: 'error', step: '', error: String(e.message || e) };
  }
}

// ---- Processes 2 & 3: (model_3 expand) -> (tool compose) -> (model_4 generate) --
async function runRound(p, round) {
  const requirements = latest(p.requirements);
  const controls = latest(p.controls);
  const isInitial = round.n === 1;
  try {
    round.status = 'directions';
    const nNew = p.preferred_prompts.length ? Math.round(controls.batchSize * controls.newRatio) : controls.batchSize;
    round.new_directions = nNew > 0
      ? await expandDirections({
        // process 2's state includes room_image_1; process 3's model_3 step does not
        roomImage: isInitial ? p.room_image : null,
        segmentation: p.segmentation_map,
        depth: p.depth_map,
        requirements,
        controls,
        preferredPrompts: p.preferred_prompts,
        count: nNew,
      })
      : [];
    round.status = 'composing';
    round.image_prompts = composeImagePrompts({
      requirements, controls, preferredPrompts: p.preferred_prompts, newDirections: round.new_directions,
    });
    round.status = 'generating';
    round.designs = round.image_prompts.map((ip, i) => ({
      id: `${round.n}-${i + 1}-${randomUUID().slice(0, 6)}`,
      round: round.n,
      prompt: ip.text,
      direction: ip.direction,
      source: ip.source,
      from: ip.from || null,
      status: 'pending',
      url: null,
      error: '',
    }));
    await Promise.all(round.designs.map((d) => renderDesign(p, d, controls)));
    round.status = 'done';
  } catch (e) {
    round.status = 'error';
    round.error = String(e.message || e);
  }
}

async function renderDesign(p, d, controls) {
  d.status = 'pending';
  d.error = '';
  try {
    const svg = await generateDesign({
      segmentation: p.segmentation_map,
      depth: p.depth_map,
      controls,
      imagePrompt: d.prompt,
      width: p.room_image.width,
      height: p.room_image.height,
    });
    const file = `${p.id}/design-${d.id}-${Date.now()}.svg`;
    await writeFile(path.join(DATA, file), svg);
    d.url = `/files/${file}`;
    d.status = 'done';
  } catch (e) {
    d.status = 'error';
    d.error = String(e.message || e);
  }
}

// ---- HTTP API ------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/files', express.static(DATA));

function getProject(req, res) {
  const p = projects.get(req.params.id);
  if (!p) res.status(404).json({ error: 'project not found' });
  return p;
}
function view(p) {
  const { busy, ...rest } = p;
  return { ...rest, busy, room_image: { ...p.room_image, path: undefined } };
}

// upload room_image_1 -> triggers process 1
app.post('/api/projects', async (req, res) => {
  const { imageBase64, mime, width, height } = req.body || {};
  if (!imageBase64 || !/^image\/(png|jpe?g|webp|gif)$/.test(mime || '') || !(width > 0 && height > 0)) {
    return res.status(400).json({ error: 'send imageBase64, an image mime type, width and height' });
  }
  const id = randomUUID().slice(0, 8);
  const ext = mime.split('/')[1].replace('jpeg', 'jpg');
  await mkdir(path.join(DATA, id), { recursive: true });
  const file = path.join(DATA, id, `room.${ext}`);
  await writeFile(file, Buffer.from(imageBase64, 'base64'));
  const p = newProject({ id, path: file, url: `/files/${id}/room.${ext}`, width, height });
  projects.set(id, p);
  analyzeRoom(p);
  res.json(view(p));
});

app.get('/api/projects/:id', (req, res) => {
  const p = getProject(req, res);
  if (p) res.json(view(p));
});

app.post('/api/projects/:id/analyze', (req, res) => {
  const p = getProject(req, res);
  if (!p) return;
  if (p.analysis.status !== 'running') analyzeRoom(p);
  res.json(view(p));
});

// human modify (requirements_n, controls_n) + start a round (process 2 the first time, process 3 after)
app.post('/api/projects/:id/generate', (req, res) => {
  const p = getProject(req, res);
  if (!p) return;
  if (p.analysis.status !== 'done') return res.status(409).json({ error: 'room analysis is not finished' });
  if (p.busy) return res.status(409).json({ error: 'a batch is already being generated' });
  const requirements = String(req.body?.requirements ?? latest(p.requirements)).slice(0, 2000);
  const controls = validateControls({ ...latest(p.controls), ...(req.body?.controls || {}) });
  if (requirements !== latest(p.requirements)) p.requirements.push(requirements);
  if (JSON.stringify(controls) !== JSON.stringify(latest(p.controls))) p.controls.push(controls);
  const round = {
    n: p.rounds.length + 1,
    requirements_version: p.requirements.length,
    controls_version: p.controls.length,
    preferred_prompts_version: p.preferred_prompts_versions,
    requirements,
    controls,
    status: 'queued',
    error: '',
    new_directions: [],
    image_prompts: [],
    designs: [],
  };
  p.rounds.push(round);
  p.busy = true;
  runRound(p, round).finally(() => { p.busy = false; });
  res.json(view(p));
});

// human select (like / bookmark) -> tool expand (preferred_prompts_n -> n+1)
app.post('/api/projects/:id/feedback', (req, res) => {
  const p = getProject(req, res);
  if (!p) return;
  const { designId, liked, bookmarked } = req.body || {};
  const design = allDesigns(p).find((d) => d.id === designId && d.status === 'done');
  if (!design) return res.status(404).json({ error: 'design not found' });
  const prev = p.liked_bookmarked[designId] || { liked: false, bookmarked: false };
  const sel = { liked: liked ?? prev.liked, bookmarked: bookmarked ?? prev.bookmarked };
  p.liked_bookmarked[designId] = sel;
  p.preferred_prompts = expandPreferred(p.preferred_prompts, { [designId]: sel }, allDesigns(p));
  p.preferred_prompts_versions += 1;
  res.json(view(p));
});

// regenerate one design with the same composed prompt (handling the ~ of model_4)
app.post('/api/projects/:id/designs/:designId/regenerate', (req, res) => {
  const p = getProject(req, res);
  if (!p) return;
  const d = allDesigns(p).find((x) => x.id === req.params.designId);
  if (!d) return res.status(404).json({ error: 'design not found' });
  if (d.status === 'pending') return res.status(409).json({ error: 'already generating' });
  const round = p.rounds.find((r) => r.n === d.round);
  renderDesign(p, d, round.controls);
  res.json(view(p));
});

await mkdir(DATA, { recursive: true });
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
