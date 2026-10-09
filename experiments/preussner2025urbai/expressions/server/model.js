// All model steps of design.json. Every call goes through callModel(), the single provider function.
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  CHALLENGE_CATEGORIES, INDICATORS, INDICATOR_LEVELS, NEED_CATEGORIES,
  validateChallenges, validateIndicators, validateSuggestions, validateNeedAssignments, sanitizeSvg,
} from './schemas.js';

// ---------------------------------------------------------------------------
// Provider: Claude Code CLI. Swap by calling setModelProvider(fn) with
// fn({prompt, images}) => Promise<string>.
// ---------------------------------------------------------------------------
export function claudeCliProvider({ prompt, images = [] }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (images.length) {
    const dirs = [...new Set(images.map((p) => path.dirname(path.resolve(p))))];
    args.push('--allowedTools', 'Read', '--add-dir', ...dirs);
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, 240_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
  });
}

let provider = claudeCliProvider;
export function setModelProvider(fn) { provider = fn; }

export async function callModel({ prompt, images = [] }) {
  return provider({ prompt, images });
}

// Extract the first JSON object from a model reply (tolerates ```json fences and prose).
export function parseJsonReply(text) {
  const t = String(text);
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : t;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}

// Call the model, parse JSON, validate; retry once with the validation error on failure.
async function structuredCall({ prompt, images }, validate) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt
      : `${prompt}\n\nYour previous answer was rejected: ${lastErr.message}. Answer again with valid JSON only.`;
    try {
      const reply = await callModel({ prompt: p, images });
      return await validate(parseJsonReply(reply));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const JSON_ONLY = 'Respond with a single JSON object and nothing else. Do not modify any files.';

const ratingsText = (ratings) => Object.entries(ratings ?? {})
  .map(([k, v]) => `- ${k}: ${v}/5`).join('\n') || '- (no ratings)';

// P1 [model extract]: project_brief_1 + site_photo_1 -> challenges_1*
export async function extractChallenges({ brief, photoPath }) {
  const prompt = `You help residents co-design a public space.
Project brief:
"""${brief}"""

Read the site photo at ${photoPath} with the Read tool. Identify the spatial challenges visible at this site
that matter for the brief. Use ONLY these categories (exact spelling):
${CHALLENGE_CATEGORIES.map((c) => `- ${c}`).join('\n')}

Return 3 to 6 challenges, most important first, each with a one-sentence note on where in the photo it shows.
${JSON_ONLY}
Format: {"challenges":[{"category":"...","note":"..."}]}`;
  return structuredCall({ prompt, images: [photoPath] }, validateChallenges);
}

// P1/P2 [model modify]~: image + region + instruction -> SVG overlay (composited into proposal by image.js)
export async function modifyImage({ brief, ratings, basePath, width, height, region, instruction, validateSvg }) {
  const px = {
    x: Math.round(region.x * width), y: Math.round(region.y * height),
    w: Math.round(region.w * width), h: Math.round(region.h * height),
  };
  const whole = region.x === 0 && region.y === 0 && region.w === 1 && region.h === 1;
  const prompt = `You are an image editor for a public-space co-design tool. Read the image at ${basePath} with the Read tool.
It is ${width}x${height} pixels.

Project brief:
"""${brief}"""
How much the resident cares about each challenge (0-5):
${ratingsText(ratings)}

The resident's requested change:
"""${instruction}"""

${whole
    ? 'The change may apply anywhere in the image; keep everything that is not affected untouched (transparent).'
    : `Draw the change ONLY inside the selected region: x=${px.x}, y=${px.y}, width=${px.w}, height=${px.h} (pixels). Anything outside it will be clipped.`}

Produce an SVG overlay with width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" that, when laid over the image,
shows the requested change as a believable architectural-visualisation sketch: respect the perspective and scale of the photo,
use opaque fills where new objects cover the scene, soft shadows, and natural colours. Leave the rest transparent.
Use only basic SVG shapes, paths, gradients and filters; no text, no external images, no scripts.

${JSON_ONLY}
Format: {"svg":"<svg ...>...</svg>","summary":"one sentence describing what was changed"}`;
  return structuredCall({ prompt, images: [basePath] }, async (out) => {
    const svg = sanitizeSvg(out.svg);
    if (validateSvg) await validateSvg(svg);
    return { svg, summary: String(out.summary ?? '').slice(0, 300) };
  });
}

// P1/P2 [model evaluate]: project_brief + challenge_ratings + proposal -> feedback_indicators*
export async function evaluateProposal({ brief, ratings, proposalPath }) {
  const prompt = `You assess design proposals for a public space. Read the proposal image at ${proposalPath} with the Read tool.

Project brief:
"""${brief}"""
Importance the resident gave to each challenge (0-5):
${ratingsText(ratings)}

For EACH indicator below, judge what the proposal does compared with a typical unimproved street: one level from
${INDICATOR_LEVELS.map((l) => `"${l}"`).join(', ')}, and a one-sentence reason grounded in what is visible.
Indicators: ${INDICATORS.join(', ')}.
${JSON_ONLY}
Format: {"indicators":[{"indicator":"...","level":"...","reason":"..."}]}`;
  return structuredCall({ prompt, images: [proposalPath] }, validateIndicators);
}

// P1/P2 [model generate]~: brief + ratings + proposal + feedback_indicators -> improvement_suggestions*
export async function suggestImprovements({ brief, ratings, proposalPath, indicators }) {
  const prompt = `You coach residents who are improving a design proposal for a public space.
Read the proposal image at ${proposalPath} with the Read tool.

Project brief:
"""${brief}"""
Importance the resident gave to each challenge (0-5):
${ratingsText(ratings)}
Assessment of the current proposal:
${indicators.map((i) => `- ${i.indicator}: ${i.level} (${i.reason})`).join('\n')}

Write 3 to 5 concrete improvement suggestions. Each is one imperative sentence the resident could use as an edit
instruction directly (e.g. "Add two benches facing the trees on the left"). Prioritise indicators that are neutral or worsen
and challenges rated highly.
${JSON_ONLY}
Format: {"suggestions":["...","..."]}`;
  return structuredCall({ prompt, images: [proposalPath] }, validateSuggestions);
}

// P4 [model assign]: submission_1 + community_ideas_1* -> need_categories_1*
export async function assignNeedCategories({ submission, ideas }) {
  const toAssign = ideas.filter((i) => i.id === submission.id || !i.needCategories?.length);
  const ids = toAssign.map((i) => i.id);
  const prompt = `You organise community ideas for a public space by the needs they address.
The newest submission is "${submission.title}" (id ${submission.id}). All community ideas that need categories:
${toAssign.map((i) => `- id ${i.id}: "${i.title}" — ${i.description}${i.summary ? ` [visual change: ${i.summary}]` : ''}${i.imagePath ? ` (image: ${i.imagePath})` : ''}`).join('\n')}
You may Read the images to see each idea.

For each idea, pick 1 to 3 need categories from this fixed list (exact spelling):
${NEED_CATEGORIES.map((c) => `- ${c}`).join('\n')}
Be consistent across ideas: similar ideas get the same categories.
${JSON_ONLY}
Format: {"assignments":[{"id":"...","categories":["..."]}]}`;
  return structuredCall({ prompt, images: toAssign.map((i) => i.imagePath).filter(Boolean) }, (out) => validateNeedAssignments(out, ids));
}
