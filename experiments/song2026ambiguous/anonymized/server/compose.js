// Transformation 2: [model compose]~  page (r1) + elements (r2*) -> scene (r3)
import { callModel, extractJson } from './model.js';

const SYSTEM = 'You are a picture-book illustrator who arranges cut-out illustrations into a single scene. You reply with JSON only.';

export function buildComposePrompt(page, elements) {
  const list = elements.map((e) => `- id "${e.id}": ${e.name}${e.tags?.length ? ` (${e.tags.join(', ')})` : ''}${e.kind === 'upload' ? ' [uploaded picture]' : ''}`).join('\n');
  return `Compose ONE illustration for this story page by arranging the selected cut-out elements.

Story page:
- Title: ${page.title || '(untitled)'}
- Text: ${page.text || '(empty)'}
- Setting: ${page.setting || '(unspecified)'}
- Mood: ${page.mood || '(unspecified)'}
- Reader age: ${page.age || '(unspecified)'}

Selected elements (use every one exactly once, and no others):
${list}

Canvas: 800x500, coordinates normalised 0..1. The sky fills the top, the ground fills below "horizon".
For each element give:
- x: horizontal centre (0..1)
- y: where the element's BASE sits (0..1; sky things like sun or birds sit high, e.g. 0.15-0.4; things standing on the ground sit at or below the horizon)
- scale: element height as a fraction of canvas height (0.08..0.9); keep sizes plausible relative to each other and use perspective (further back = higher y-base near horizon and smaller)
- flip: true to mirror horizontally (e.g. to make characters face each other)
- z: integer layer, higher is in front
Choose sky and ground colours (hex) and horizon (0.3..0.85) that fit setting and mood. Write a short caption (max 12 words) drawn from the page text.

Reply with JSON only, no prose:
{"background":{"sky":"#RRGGBB","ground":"#RRGGBB","horizon":0.6},"elements":[{"id":"...","x":0.5,"y":0.7,"scale":0.3,"flip":false,"z":1}],"caption":"...","rationale":"one sentence"}`;
}

const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

/** Validate and repair a model layout so it only places the selected elements, each exactly once. */
export function validateScene(raw, elements) {
  const ids = new Set(elements.map((e) => e.id));
  const seen = new Set();
  const placed = [];
  for (const p of Array.isArray(raw?.elements) ? raw.elements : []) {
    if (!ids.has(p?.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    placed.push({
      id: p.id,
      x: clamp(p.x, 0, 1, 0.5),
      y: clamp(p.y, 0.05, 1, 0.8),
      scale: clamp(p.scale, 0.05, 0.95, 0.3),
      flip: !!p.flip,
      z: Math.round(clamp(p.z, -100, 100, 0)),
    });
  }
  const missing = elements.filter((e) => !seen.has(e.id));
  missing.forEach((e, i) => placed.push({ id: e.id, x: (i + 1) / (missing.length + 1), y: 0.85, scale: 0.25, flip: false, z: 50 + i }));
  const bg = raw?.background || {};
  return {
    background: { sky: hex(bg.sky, '#BFE3FF'), ground: hex(bg.ground, '#8BC97A'), horizon: clamp(bg.horizon, 0.3, 0.85, 0.62) },
    elements: placed,
    caption: typeof raw?.caption === 'string' ? raw.caption.slice(0, 120) : '',
    rationale: typeof raw?.rationale === 'string' ? raw.rationale.slice(0, 300) : '',
    repaired: missing.map((e) => e.id),
  };
}

export async function composeScene(page, elements, model = callModel) {
  if (!elements.length) throw new Error('Select at least one element first');
  const text = await model({ system: SYSTEM, prompt: buildComposePrompt(page, elements) });
  return validateScene(extractJson(text), elements);
}
