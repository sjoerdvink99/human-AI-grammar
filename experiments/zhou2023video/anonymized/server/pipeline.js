// Process 2: one run of the try-on pipeline. Each step is named after its grammar transformation and
// builds its prompt only from representations present in the state before it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { callModel } from './model.js';
import { tool1Match, tool2Select, tool3Compose } from './tools.js';
import { CATEGORIES, PALETTES } from './assets.js';
import { PATHS } from './paths.js';
import { listCatalog, listGallery, getLikes, getCatalogUse, bumpCatalogUse, saveRun, loadRun, urlFor } from './store.js';

// ---------- output schemas (validation of model outputs) ----------
const unit = z.coerce.number().transform((v) => Math.min(1, Math.max(0, v)));
const point = z.tuple([unit, unit]);
const box = z.tuple([unit, unit, unit, unit]).transform(([a, b, c, d]) => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]);
export const STYLE_DIMS = ['warmth', 'saturation', 'lightness', 'contrast', 'formality', 'pattern'];
const styleVector = z.object(Object.fromEntries(STYLE_DIMS.map((d) => [d, unit])));

const S_model1 = z.object({ r6: styleVector, r7: z.array(z.object({ id: z.string(), vector: styleVector })) });
const S_model2eval = z.object({ verdict: z.enum(PALETTES), rationale: z.string().max(400) });
const S_landmarks = z.object({ left_anchor: point, right_anchor: point, left_hem: point, right_hem: point });
const S_mask = z.object({ polygon: z.array(point).min(3).max(80) });
const JOINTS = ['neck', 'left_shoulder', 'right_shoulder', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
const S_pose = z.object(Object.fromEntries(JOINTS.map((j) => [j, point.nullable().optional().transform((v) => v ?? null)])));
const PARTS = ['head', 'torso', 'left_arm', 'right_arm', 'left_leg', 'right_leg'];
const S_parts = z.object(Object.fromEntries(PARTS.map((p) => [p, box.nullable().optional().transform((v) => v ?? null)])));

const COORDS = 'Coordinates are normalised: x from 0 (left edge) to 1 (right edge), y from 0 (top) to 1 (bottom). "left" and "right" always mean the IMAGE left/right side, not the person\'s own left/right.';

// ---------- steps ----------
export const STEPS = [
  { key: 'model_1 extract', out: ['r6', 'r7'] },
  { key: 'model_2 evaluate', out: ['r8'] },
  { key: 'tool_1 match', out: ['r9'] },
  { key: 'model_2 extract', out: ['r10'] },
  { key: 'model_3 extract', out: ['r11'] },
  { key: 'model_4 extract', out: ['r12'] },
  { key: 'model_5 extract', out: ['r13'] },
  { key: 'tool_2 select', out: ['r14', 'r15'] },
  { key: 'tool_3 compose', out: ['r16'] },
  { key: 'human_2 evaluate', out: ['r17'] },
];

/** model_1 extract: r3 + r2* -> r6 + r7* */
async function model1Extract(run) {
  const liked = run.r2;
  const dims = STYLE_DIMS.join(', ');
  const out = await callModel('model_1', {
    images: [{ label: 'PHOTO (person)', path: run.r3.path }, ...liked.map((g) => ({ label: `LIKED ${g.id}`, path: g.path }))],
    prompt: `Describe each image as a style vector with these dimensions, each a number from 0 to 1:
warmth (0 cool colours … 1 warm colours), saturation (0 muted … 1 vivid), lightness (0 dark … 1 light),
contrast (0 low … 1 high), formality (0 casual … 1 formal), pattern (0 plain … 1 busy pattern).
For PHOTO, describe the person's overall colouring (skin, hair, current clothing, background excluded).
For every LIKED image, describe the garment.
Return {"r6": {${dims}}, "r7": [{"id": "<LIKED id>", "vector": {${dims}}}, ...]} with one r7 entry per LIKED image.`,
    schema: S_model1,
  });
  const ids = new Set(liked.map((g) => g.id));
  const r7 = out.r7.filter((v) => ids.has(v.id));
  if (r7.length !== liked.length) throw new Error(`model_1 returned ${r7.length} of ${liked.length} liked-garment vectors`);
  return { r6: out.r6, r7 };
}

/** model_2 evaluate: r6 + r7* + r3 + r4 -> r8 */
async function model2Evaluate(run) {
  const out = await callModel('model_2', {
    images: [{ label: 'PHOTO (person)', path: run.r3.path }],
    prompt: `A shopper wants a new garment of category "${run.r4}".
Their own style vector (r6): ${JSON.stringify(run.r6)}
Style vectors of garments they liked (r7): ${JSON.stringify(run.r7.map((v) => v.vector))}
Dimensions are 0..1: warmth, saturation, lightness, contrast, formality, pattern.
Evaluate which colour palette family suits this shopper best, weighing their liked garments and their own colouring in the PHOTO.
Choose exactly one of: ${PALETTES.join(', ')}.
Return {"verdict": "<one of the four>", "rationale": "<one or two sentences>"}.`,
    schema: S_model2eval,
  });
  return { r8: out.verdict, r8_rationale: out.rationale };
}

/** tool_1 match: r4 + r8 + r5* -> r9 */
function tool1(run) {
  const r5 = listCatalog();
  const { item, exactPalette } = tool1Match(run.r4, run.r8, r5, getCatalogUse());
  bumpCatalogUse(item.id);
  return { r9: { id: item.id, name: item.name, category: item.category, palette: item.palette, path: item.path, url: item.url, exactPalette } };
}

/** model_2 extract: r9 -> r10 (garment landmarks) */
async function model2Extract(run) {
  const cat = run.r9.category;
  const anchorDesc = cat === 'bottom'
    ? 'left_anchor / right_anchor = the two outer corners of the waistband'
    : 'left_anchor / right_anchor = the two shoulder seam points (where sleeve meets body, or strap top for a dress)';
  const hemDesc = cat === 'bottom'
    ? 'left_hem / right_hem = the bottom centre of the left leg opening and of the right leg opening'
    : 'left_hem / right_hem = the two bottom corners of the garment body hem';
  const r10 = await callModel('model_2', {
    images: [{ label: 'GARMENT', path: run.r9.path }],
    prompt: `The GARMENT image shows a ${cat} laid flat, front view. Locate its landmarks:
${anchorDesc}; ${hemDesc}.
${COORDS}
Return {"left_anchor": [x,y], "right_anchor": [x,y], "left_hem": [x,y], "right_hem": [x,y]}.`,
    schema: S_landmarks,
  });
  if (r10.left_anchor[0] > r10.right_anchor[0]) [r10.left_anchor, r10.right_anchor] = [r10.right_anchor, r10.left_anchor];
  if (r10.left_hem[0] > r10.right_hem[0]) [r10.left_hem, r10.right_hem] = [r10.right_hem, r10.left_hem];
  return { r10 };
}

/** model_3 extract: r9 + r10 -> r11 (garment mask polygon) */
async function model3Extract(run) {
  const r11 = await callModel('model_3', {
    images: [{ label: 'GARMENT', path: run.r9.path }],
    prompt: `Outline the ${run.r9.category} in the GARMENT image with a tight polygon of 12 to 40 points, in order around the outline,
including sleeves, collar and leg openings, excluding the background.
Known landmarks on this garment (r10): ${JSON.stringify(run.r10)}
${COORDS}
Return {"polygon": [[x,y], ...]}.`,
    schema: S_mask,
  });
  return { r11 };
}

/** model_4 extract: r3 -> r12 (pose keypoints) */
async function model4Extract(run) {
  const r12 = await callModel('model_4', {
    images: [{ label: 'PHOTO', path: run.r3.path }],
    prompt: `Estimate the body pose of the main person in PHOTO. Give the joint centre for: ${JOINTS.join(', ')}.
Use null for a joint that is not visible. "left_shoulder" is the shoulder on the IMAGE left.
${COORDS}
Return {${JOINTS.map((j) => `"${j}": [x,y]`).join(', ')}}.`,
    schema: S_pose,
  });
  for (const pair of [['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip'], ['left_knee', 'right_knee'], ['left_ankle', 'right_ankle']]) {
    const [a, b] = pair;
    if (r12[a] && r12[b] && r12[a][0] > r12[b][0]) [r12[a], r12[b]] = [r12[b], r12[a]];
  }
  return { r12 };
}

/** model_5 extract: r3 + r12 -> r13 (body-part boxes) */
async function model5Extract(run) {
  const r13 = await callModel('model_5', {
    images: [{ label: 'PHOTO', path: run.r3.path }],
    prompt: `Segment the main person in PHOTO into body parts and give a bounding box [x0,y0,x1,y1] for each of: ${PARTS.join(', ')}.
Arms include hands; legs run from hip to ankle; torso runs from shoulders to hips. Use null when a part is not visible.
Pose keypoints already estimated for this photo (r12), for reference: ${JSON.stringify(run.r12)}
${COORDS}
Return {${PARTS.map((p) => `"${p}": [x0,y0,x1,y1]`).join(', ')}}.`,
    schema: S_parts,
  });
  return { r13 };
}

/** tool_2 select: r9 + r10 + r11 + r12 + r13 -> r14 + r15 */
async function tool2(run) {
  const g = await sharp(run.r9.path).metadata();
  const p = await sharp(run.r3.path).metadata();
  const { r14, r15 } = tool2Select({
    category: run.r9.category, r9Size: [g.width, g.height], r3Size: [p.width, p.height],
    r10: run.r10, r11: run.r11, r12: run.r12, r13: run.r13,
  });
  return { r14, r15 };
}

/** tool_3 compose: r3 + r9 + r14 + r15 -> r16 */
async function tool3(run) {
  const buf = await tool3Compose({ r3Path: run.r3.path, r9Path: run.r9.path, r14: run.r14, r15: run.r15 });
  const file = path.join(PATHS.results, `${run.id}.png`);
  fs.writeFileSync(file, buf);
  return { r16: { path: file, url: urlFor(file) + '?v=' + Date.now() } };
}

const IMPL = {
  'model_1 extract': model1Extract,
  'model_2 evaluate': model2Evaluate,
  'tool_1 match': tool1,
  'model_2 extract': model2Extract,
  'model_3 extract': model3Extract,
  'model_4 extract': model4Extract,
  'model_5 extract': model5Extract,
  'tool_2 select': tool2,
  'tool_3 compose': tool3,
};

// ---------- run lifecycle ----------
const live = new Map();

export function getRun(id) {
  return live.get(id) || loadRun(id);
}

/** Start process 2 from the shared r2 (process 1 output), a chosen r3 photo and r4 category. */
export function startRun({ r3, r4 }) {
  if (!CATEGORIES.includes(r4)) throw new Error('r4 must be one of ' + CATEGORIES.join(', '));
  const likes = new Set(getLikes());
  const r2 = listGallery().filter((g) => likes.has(g.id)).map(({ id, name, path: p, url }) => ({ id, name, path: p, url }));
  if (!r2.length) throw new Error('Select at least one liked garment in the Taste tab first (r2 is empty).');
  if (r2.length > 8) throw new Error('Select at most 8 liked garments (r2) so model_1 can view them all.');
  const run = {
    id: new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex'),
    createdAt: new Date().toISOString(),
    r2, r3, r4,
    steps: STEPS.map((s) => ({ key: s.key, status: 'pending', error: null, ms: null })),
  };
  live.set(run.id, run);
  saveRun(run);
  execute(run, 0);
  return run;
}

/** Re-run from a failed or completed model/tool step (regeneration); later outputs are cleared. */
export function retryFrom(id, stepIndex) {
  const run = getRun(id);
  if (!run) throw new Error('no such run');
  if (run.steps.some((s) => s.status === 'running')) throw new Error('run is still in progress');
  if (stepIndex < 0 || stepIndex >= STEPS.length - 1) throw new Error('bad step');
  for (let i = stepIndex; i < STEPS.length; i++) {
    run.steps[i] = { key: STEPS[i].key, status: 'pending', error: null, ms: null };
    for (const k of STEPS[i].out) delete run[k];
  }
  delete run.r8_rationale;
  live.set(run.id, run);
  saveRun(run);
  execute(run, stepIndex);
  return run;
}

async function execute(run, from) {
  for (let i = from; i < STEPS.length - 1; i++) {
    const step = run.steps[i];
    step.status = 'running';
    const t0 = Date.now();
    saveRun(run);
    try {
      Object.assign(run, await IMPL[step.key](run));
      step.status = 'done';
    } catch (e) {
      step.status = 'error';
      step.error = e.message;
      step.ms = Date.now() - t0;
      saveRun(run);
      return;
    }
    step.ms = Date.now() - t0;
    saveRun(run);
  }
  run.steps[STEPS.length - 1].status = 'waiting'; // human_2 evaluate
  saveRun(run);
}

/** human_2 evaluate: r16 -> r17 */
export function setVerdict(id, verdict) {
  if (!['like', 'dislike'].includes(verdict)) throw new Error('r17 must be like or dislike');
  const run = getRun(id);
  if (!run?.r16) throw new Error('no try-on image to evaluate yet');
  run.r17 = verdict;
  run.steps[STEPS.length - 1].status = 'done';
  saveRun(run);
  return run;
}
