// One prompt per model operation in the design, plus validation of each output.
import { callModel } from './model.ts';

// ---------- shared types (mirrored in src/types.ts) ----------
export interface PromptDetails {
  setting: string;
  objects: string[];
  lighting: string;
  colors: string;
  style: string;
  mood: string;
}
export interface Region { x: number; y: number; w: number; h: number }
export interface DetectedObject { label: string; polygon: [number, number][] }

// ---------- helpers ----------
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model returned no JSON');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

const str = (v: unknown, max = 400) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

export function validatePromptDetails(v: unknown): PromptDetails {
  const o = (v ?? {}) as Record<string, unknown>;
  const objects = Array.isArray(o.objects)
    ? o.objects.map((x) => str(x, 80)).filter((x): x is string => !!x).slice(0, 12)
    : [];
  const d = {
    setting: str(o.setting),
    objects,
    lighting: str(o.lighting, 200),
    colors: str(o.colors, 200),
    style: str(o.style, 200),
    mood: str(o.mood, 200),
  };
  if (!d.setting) throw new Error('prompt_details missing "setting"');
  return {
    setting: d.setting,
    objects: d.objects,
    lighting: d.lighting ?? 'soft natural light',
    colors: d.colors ?? 'harmonious palette',
    style: d.style ?? 'detailed flat illustration',
    mood: d.mood ?? 'welcoming',
  };
}

/** Make an SVG safe to rasterise and force its canvas size. */
export function sanitizeSvg(text: string, width: number, height: number): string {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('model returned no <svg> element');
  let svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  svg = svg.replace(/(href\s*=\s*)("https?:[^"]*"|'https?:[^']*')/gi, '$1"#"');
  // normalise root attributes
  svg = svg.replace(/<svg\b([^>]*)>/i, (_all, attrs: string) => {
    const hasViewBox = /viewBox\s*=/.test(attrs);
    const vb = hasViewBox ? attrs.match(/viewBox\s*=\s*("[^"]*"|'[^']*')/)![0] : `viewBox="0 0 ${width} ${height}"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" ${vb} preserveAspectRatio="xMidYMid slice">`;
  });
  if (svg.length < 200) throw new Error('model returned an empty SVG');
  return svg;
}

const SVG_RULES = (w: number, h: number) => `
Output rules:
- Reply with exactly one SVG document and nothing else: <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ...>...</svg>
- The SVG is a rendered IMAGE, so make it look like a rich, painterly/illustrated photograph: fill the whole canvas, use linearGradient/radialGradient for lighting and depth, layered shapes, shadows, and many small details (textures, props, reflections).
- Never draw people, faces, avatars, or text/letters.
- No <script>, no <foreignObject>, no external images or fonts.
- Keep it under about 40 KB.`;

async function svgCall(role: string, prompt: string, images: Record<string, string>, w: number, h: number) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ role, prompt: prompt + SVG_RULES(w, h), images });
      return sanitizeSvg(text, w, h);
    } catch (e) {
      lastErr = e;
      console.warn(`[model] ${role} attempt ${attempt + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr;
}

// ---------- model_1 expand (P2, P3, P4) ----------
export async function expandPrompt(input: {
  kind: 'blend' | 'upload' | 'restyle';
  activity?: string;
  theme?: string;
  instruction?: string;
  settings?: Record<string, unknown>;
  participantCount?: number;
}): Promise<PromptDetails> {
  const task =
    input.kind === 'restyle'
      ? `A group's shared video-meeting environment is being restyled.
Restyle instruction from the user: "${input.instruction ?? ''}"
Restyle settings: ${JSON.stringify(input.settings ?? {})}`
      : `A group of ${input.participantCount ?? 'several'} people is meeting on a video call and wants a shared virtual environment that suits their meeting.
Meeting activity: "${input.activity ?? ''}"
Meeting theme: "${input.theme ?? ''}"
Composition settings: ${JSON.stringify(input.settings ?? {})}
${input.kind === 'upload' ? 'The environment will be produced by transforming an image the user uploaded, so describe the target look rather than a brand-new layout.' : 'The participants will appear side by side in the lower half of the scene, so the environment should have open floor space there and a piece of furniture (table, desk, counter, railing...) along the bottom edge they can sit or stand behind.'}`;
  const prompt = `${task}

Expand this into a detailed description of the environment for an image generator.
Return ONLY a JSON object with these string fields and one array:
{"setting": "one sentence describing the place", "objects": ["3-8 concrete props that support the activity"], "lighting": "...", "colors": "...", "style": "...", "mood": "..."}`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ role: 'model_1 expand', prompt });
      return validatePromptDetails(extractJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- model_2 modify (P1): fill the hole a removed person left ----------
export function fillBackground(image: string, w: number, h: number) {
  return svgCall(
    'model_2 modify',
    `The image background.png is a still from a participant's webcam with the person removed. The removed area is painted solid magenta (#FF00FF).
Recreate this background as an SVG at ${w}x${h}: reproduce the walls, furniture, windows, colours and lighting you see as faithfully as you can, and fill the magenta area with whatever plausibly was behind the person (continue walls, shelves, etc.). There must be no magenta in the result.`,
    { 'background.png': image },
    w,
    h,
  );
}

// ---------- model_2 generate (P2): blended environment ----------
export function generateEnvironment(image: string, generationPrompt: string, w: number, h: number) {
  return svgCall(
    'model_2 generate',
    `The image layout.png (${w}x${h}) shows the participants' own room backgrounds placed where each participant will appear. Everything painted solid magenta (#FF00FF) is empty space you must fill.
Generate one coherent environment that blends these backgrounds into a single shared space: around each placed background, continue its colours, materials and objects so the transitions are seamless, and fill the rest of the canvas according to this description:

${generationPrompt}

Keep the regions where the backgrounds are placed visually consistent with those backgrounds (similar colours and objects at the same positions), keep open space for people in the lower-middle area, and put a table/desk/counter along the bottom edge.`,
    { 'layout.png': image },
    w,
    h,
  );
}

// ---------- model_3 modify (P3, P4): image-to-image ----------
export function modifyImage(image: string, prompt: string, strength: number, w: number, h: number) {
  const s = Math.max(0, Math.min(1, strength));
  const guidance =
    s < 0.35
      ? 'Keep the composition, perspective, and all objects in the same places; change mostly colours, materials, lighting and style.'
      : s < 0.7
        ? 'Keep the overall composition and perspective; you may replace or add objects to match the description.'
        : 'Use the image only as a loose guide for composition; transform it strongly toward the description.';
  return svgCall(
    'model_3 modify',
    `The image source.png (${w}x${h}) is the current environment of a video meeting.
Redraw it as an SVG transformed according to this description:

${prompt}

Transformation strength: ${s.toFixed(2)} (0 = unchanged, 1 = completely new). ${guidance}
Keep open space for people in the lower-middle area and a table/desk/counter along the bottom edge.`,
    { 'source.png': image },
    w,
    h,
  );
}

// ---------- model_4 modify (P5): regional edit ----------
export function inpaintRegion(image: string, region: Region, instruction: string) {
  const w = Math.max(16, Math.round(region.w));
  const h = Math.max(16, Math.round(region.h));
  return svgCall(
    'model_4 modify',
    `The image scene.png is a video-meeting environment. The user selected the rectangle outlined in bright cyan, at x=${Math.round(region.x)}, y=${Math.round(region.y)}, width ${w}, height ${h} pixels.
Edit only that region according to this instruction: "${instruction}".
Draw ONLY the new content of that rectangle as an SVG of size ${w}x${h} (its top-left corner corresponds to the rectangle's top-left). Match the perspective, lighting and colours of the surrounding image so it blends in at the edges; do not draw the cyan outline.`,
    { 'scene.png': image },
    w,
    h,
  );
}

// ---------- model_5 extract (P2..P5): foreground objects ----------
export async function extractForeground(image: string, w: number, h: number): Promise<DetectedObject[]> {
  const prompt = `The image environment.png is a virtual background for a video meeting. People will be composited into the lower-middle part of it.
Find the foreground objects that a person standing or sitting in that area would naturally be BEHIND (e.g. tables, desks, counters, sofas' front edges, railings, plants or props in the front). Ignore walls, floor, sky and anything in the background.
Return ONLY JSON: {"objects": [{"label": "table", "polygon": [[x,y], ...]}]} where coordinates are fractions of image width/height between 0 and 1, the polygon traces the object's outline tightly with 4-16 points. Return at most 5 objects; return {"objects": []} if there are none.`;
  const text = await callModel({ role: 'model_5 extract', prompt, images: { 'environment.png': image } });
  const raw = extractJson(text) as { objects?: unknown };
  const list = Array.isArray(raw) ? raw : Array.isArray(raw.objects) ? raw.objects : [];
  return validateObjects(list, w, h);
}

export function validateObjects(list: unknown[], w = 1, h = 1): DetectedObject[] {
  const out: DetectedObject[] = [];
  for (const item of list.slice(0, 5)) {
    const o = item as { label?: unknown; polygon?: unknown };
    if (!Array.isArray(o.polygon)) continue;
    const pts = o.polygon
      .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && p.every((n) => typeof n === 'number'))
      // accept pixel coordinates too: anything clearly above 1 is treated as pixels
      .map(([x, y]) => [x > 1.5 ? x / w : x, y > 1.5 ? y / h : y])
      .map(([x, y]) => [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))] as [number, number]);
    if (pts.length < 3) continue;
    out.push({ label: str(o.label, 40) ?? 'object', polygon: pts });
  }
  return out;
}
