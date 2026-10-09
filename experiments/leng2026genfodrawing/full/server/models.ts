// model_2 (vision-language / language model) and model_4 (sketch-conditioned image generation)
// operations. One prompt + output schema per design operation; each prompt is built only from
// the representations in the state that precedes the operation.
import { callModel, type ModelImage } from './provider.ts';
import type {
  Association,
  AssociationSettings,
  AssociationVariantSettings,
  Box,
  Layout,
  Style,
  VisualSettings,
} from '../src/types.ts';

const SYSTEM_M2 =
  'You are the creative vision-language assistant inside a drawing tool that helps people turn a real, ' +
  'everyday physical object (a "found object") into part of an imaginative hand drawing. The object will be ' +
  'placed on paper and the person draws around it, so ideas must exploit the object\'s actual silhouette, ' +
  'proportions and colour. Answer only through the requested JSON structure.';

const str = { type: 'string' };
const strArr = { type: 'array', items: str };
const assocSchema = {
  type: 'object',
  properties: { subject: str, component: str, rationale: str },
  required: ['subject', 'component', 'rationale'],
};

function objImage(found_object: string): ModelImage[] {
  return [{ name: 'found_object.png', dataUrl: found_object }];
}

function clean(s: unknown): string {
  return typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
}

function validAssociations(list: unknown): Association[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Association[] = [];
  for (const a of list as Association[]) {
    const subject = clean(a?.subject);
    const component = clean(a?.component);
    if (!subject || !component || subject.length > 60 || component.length > 60) continue;
    const key = `${subject}|${component}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ subject, component, rationale: clean(a.rationale) });
  }
  return out;
}

// ── Process 1 ─────────────────────────────────────────────────────────────

/** [model_2 generate]~ found_object + association_settings → association_candidates* */
export async function generateAssociations(found_object: string, s: AssociationSettings): Promise<Association[]> {
  const interp =
    s.interpretation === 'whole'
      ? 'The object should become the WHOLE subject (component = the subject\'s entire body).'
      : s.interpretation === 'part'
        ? 'The object should become a PART of a larger subject (e.g. a wheel, a hat, a belly, a wing).'
        : 'The object may become either the whole subject or a part of it.';
  const res = await callModel<{ candidates: Association[] }>({
    op: 'model_2 generate association_candidates',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `The image shows a found object cut out of a photo (transparent background).\n` +
      `Look closely at its outline, proportions, holes, protrusions and colours, and propose ${s.count} ` +
      `distinct things its SHAPE could become in a drawing. Each idea is a pair:\n` +
      `- subject: the thing the finished drawing depicts (e.g. "hedgehog")\n` +
      `- component: which part of that subject the object physically forms (e.g. "the hedgehog's spiky back")\n` +
      `- rationale: one short sentence on which visual feature of the object makes this work.\n\n` +
      `${interp}\n` +
      `Preferred categories: ${s.categories.length ? s.categories.join(', ') : 'any'}.\n` +
      (s.interests.trim() ? `The person's interests: ${s.interests.trim()}.\n` : '') +
      `Vary the subjects; avoid ideas that only match the object's name rather than its shape.`,
    schema: {
      type: 'object',
      properties: { candidates: { type: 'array', items: assocSchema } },
      required: ['candidates'],
    },
  });
  const list = validAssociations(res.candidates);
  if (!list.length) throw new Error('model_2 returned no usable association candidates');
  return list;
}

interface Judgement {
  index: number;
  fit: number;
  reason: string;
}
const judgeSchema = {
  type: 'object',
  properties: {
    judgements: {
      type: 'array',
      items: {
        type: 'object',
        properties: { index: { type: 'integer' }, fit: { type: 'number' }, reason: str },
        required: ['index', 'fit', 'reason'],
      },
    },
  },
  required: ['judgements'],
};

function applyJudgements(cands: Association[], js: Judgement[], minFit: number, keepAtLeast: number): Association[] {
  const scored = cands.map((c, i) => {
    const j = js.find((x) => x.index === i + 1);
    const fit = j ? Math.max(0, Math.min(1, Number(j.fit) || 0)) : 0;
    return { ...c, fit, rationale: c.rationale || j?.reason || '' };
  });
  scored.sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0));
  const good = scored.filter((c) => (c.fit ?? 0) >= minFit);
  return good.length >= keepAtLeast ? good : scored.slice(0, keepAtLeast);
}

/** [model_2 select] association_candidates* → associations* (keeps the suitable ones). */
export async function selectAssociations(found_object: string, candidates: Association[]): Promise<Association[]> {
  const res = await callModel<{ judgements: Judgement[] }>({
    op: 'model_2 select associations',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `The image shows a found object. Judge each proposed idea by how well the object's real silhouette and ` +
      `proportions can physically serve as the named component, so that a person could draw the rest around it.\n` +
      `Give fit from 0 (shape does not match) to 1 (shape matches convincingly).\n\n` +
      candidates.map((c, i) => `${i + 1}. subject: ${c.subject}; component: ${c.component}`).join('\n'),
    schema: judgeSchema,
  });
  return applyJudgements(candidates, res.judgements ?? [], 0.5, Math.min(3, candidates.length));
}

/** [model_2 generate]~ found_object + association + visual_settings → description_candidates* */
export async function generateDescriptions(
  found_object: string,
  association: Association,
  v: VisualSettings,
  n = 6,
): Promise<string[]> {
  const res = await callModel<{ descriptions: string[] }>({
    op: 'model_2 generate description_candidates',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `Idea: the found object in the image becomes "${association.component}" of a ${association.subject}.\n` +
      `Write ${n} different visual scene descriptions for a drawing built around the object.\n` +
      `Mood: ${v.mood}. Composition mode: ${v.composition}.\n` +
      `Each description: 2–3 sentences (30–70 words), concrete and drawable, naming the visible elements ` +
      `(the subject's other body parts, props, background items). Say explicitly where the found object sits ` +
      `in the picture. Make the ${n} descriptions clearly different from each other.`,
    schema: { type: 'object', properties: { descriptions: strArr }, required: ['descriptions'] },
  });
  const out = (res.descriptions ?? []).map(clean).filter(Boolean);
  if (!out.length) throw new Error('model_2 returned no descriptions');
  return out;
}

/** [model_2 extract] visual_descriptions* → elements* (one list per description) */
export async function extractElements(descriptions: string[], association: Association): Promise<string[][]> {
  const res = await callModel<{ items: { index: number; elements: string[] }[] }>({
    op: 'model_2 extract elements',
    system: SYSTEM_M2,
    prompt:
      `For each scene description below, list the distinct drawable elements it mentions, as short noun ` +
      `phrases (1–4 words). Do NOT include "${association.component}" itself, because the real object provides it. ` +
      `List 3–8 elements per description.\n\n` +
      descriptions.map((d, i) => `${i + 1}. ${d}`).join('\n'),
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { index: { type: 'integer' }, elements: strArr },
            required: ['index', 'elements'],
          },
        },
      },
      required: ['items'],
    },
  });
  return descriptions.map((_, i) => dedupeShort(res.items?.find((x) => x.index === i + 1)?.elements ?? []));
}

function dedupeShort(list: string[]): string[] {
  const seen = new Set<string>();
  return list
    .map(clean)
    .filter((e) => e && e.split(' ').length <= 6)
    .filter((e) => (seen.has(e.toLowerCase()) ? false : (seen.add(e.toLowerCase()), true)));
}

/** [model_2 expand]~ visual_descriptions* + elements* → suggested_elements* */
export async function expandElements(
  descriptions: string[],
  elements: string[][],
  association: Association,
  v: VisualSettings,
): Promise<string[][]> {
  const res = await callModel<{ items: { index: number; suggested: string[] }[] }>({
    op: 'model_2 expand suggested_elements',
    system: SYSTEM_M2,
    prompt:
      `The drawing shows a ${association.subject} (the found object is "${association.component}"). ` +
      `Mood: ${v.mood}; composition: ${v.composition}.\n` +
      `For each description, propose 3 additional elements (short noun phrases) that are NOT already listed and ` +
      `that would enrich the scene while fitting the mood.\n\n` +
      descriptions.map((d, i) => `${i + 1}. ${d}\n   existing elements: ${elements[i].join(', ')}`).join('\n'),
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { index: { type: 'integer' }, suggested: strArr },
            required: ['index', 'suggested'],
          },
        },
      },
      required: ['items'],
    },
  });
  return descriptions.map((_, i) => {
    const existing = new Set(elements[i].map((e) => e.toLowerCase()));
    return dedupeShort(res.items?.find((x) => x.index === i + 1)?.suggested ?? []).filter(
      (e) => !existing.has(e.toLowerCase()),
    );
  });
}

/** [model_2 generate]~ found_object + description + chosen_elements → layout (object box kept where the user put it) */
export async function generateLayout(
  found_object: string,
  objectBox: Box,
  description: string,
  chosen_elements: string[],
): Promise<Layout> {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const res = await callModel<{ boxes: { label: string; x: number; y: number; w: number; h: number }[] }>({
    op: 'model_2 generate layout',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `Plan a drawing layout on a landscape canvas (width 800, height 600). Coordinates are normalized 0–1 ` +
      `(x,y = top-left corner, w,h = size).\n` +
      `The found object (image attached) is fixed at x=${r(objectBox.x)}, y=${r(objectBox.y)}, w=${r(objectBox.w)}, h=${r(objectBox.h)}.\n` +
      `Scene: ${description}\n` +
      `Place one bounding box for EACH of these elements, using exactly these labels: ${chosen_elements.map((e) => `"${e}"`).join(', ')}.\n` +
      `Boxes must stay inside the canvas, have plausible relative sizes, connect logically to the object ` +
      `(e.g. a head attached where the object's top is), and avoid covering the object unless the element ` +
      `naturally overlaps it.`,
    schema: {
      type: 'object',
      properties: {
        boxes: {
          type: 'array',
          items: {
            type: 'object',
            properties: { label: str, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
            required: ['label', 'x', 'y', 'w', 'h'],
          },
        },
      },
      required: ['boxes'],
    },
  });
  return validateLayout(objectBox, chosen_elements, res.boxes ?? []);
}

/** Enforce: one in-canvas box per chosen element, object box unchanged. */
export function validateLayout(
  objectBox: Box,
  chosen_elements: string[],
  boxes: { label: string; x: number; y: number; w: number; h: number }[],
): Layout {
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
  const out: Layout = [{ ...objectBox, kind: 'object', id: 'object' }];
  chosen_elements.forEach((label, i) => {
    const b =
      boxes.find((x) => clean(x.label).toLowerCase() === label.toLowerCase()) ??
      boxes.find((x) => clean(x.label).toLowerCase().includes(label.toLowerCase().split(' ').pop()!));
    let w = clamp(b?.w ?? 0.15, 0.03, 1);
    let h = clamp(b?.h ?? 0.15, 0.03, 1);
    let x = b ? clamp(b.x, 0, 1 - w) : clamp(0.05 + (i % 4) * 0.23, 0, 1 - w);
    let y = b ? clamp(b.y, 0, 1 - h) : clamp(0.05 + Math.floor(i / 4) * 0.25, 0, 1 - h);
    out.push({ id: `e${i + 1}`, label, kind: 'element', x, y, w, h });
  });
  return out;
}

/** [model_2 compose]~ found_object + description + chosen_elements + layout + sketch + style → image_prompt */
export async function composeImagePrompt(
  found_object: string,
  sketch: string,
  description: string,
  chosen_elements: string[],
  layout: Layout,
  style: Style,
): Promise<string> {
  const res = await callModel<{ prompt: string }>({
    op: 'model_2 compose image_prompt',
    system: SYSTEM_M2,
    images: [
      { name: 'found_object.png', dataUrl: found_object },
      { name: 'sketch.png', dataUrl: sketch },
    ],
    prompt:
      `found_object.png is the real object; sketch.png is the user's rough sketch with the layout boxes.\n` +
      `Write a single text-to-image prompt (40–90 words) for a sketch-conditioned image generator.\n` +
      `Scene description: ${description}\n` +
      `Elements that must appear: ${chosen_elements.join(', ')}.\n` +
      `Layout boxes: ${layout.map((b) => b.label).join(', ')}.\n` +
      `Describe how the object's shape is integrated. Drawing style: ${style.style}, ${style.detail} detail, ` +
      `suitable as a reference a person can copy by hand with pencil. Plain white background, no text.`,
    schema: { type: 'object', properties: { prompt: str }, required: ['prompt'] },
  });
  const p = clean(res.prompt);
  if (!p) throw new Error('model_2 returned an empty image prompt');
  return p;
}

// ── model_4: sketch-conditioned image generation ──────────────────────────

const SYSTEM_M4 =
  'You are an image generator that outputs a single standalone SVG illustration. You are conditioned on a ' +
  'rough sketch image and a layout of labeled bounding boxes, and you must follow both closely.';

/** [model_4 generate]~ sketch + layout + image_prompt → image_candidates* (SVG strings) */
export async function generateImages(
  sketch: string,
  layout: Layout,
  image_prompt: string,
  n = 4,
): Promise<string[]> {
  const px = (b: Box) =>
    `x=${Math.round(b.x * 800)} y=${Math.round(b.y * 600)} w=${Math.round(b.w * 800)} h=${Math.round(b.h * 600)}`;
  const obj = layout.find((b) => b.kind === 'object');
  const variations = ['', 'Variation: bolder outlines.', 'Variation: more playful details.', 'Variation: softer, rounder forms.', 'Variation: more texture.', 'Variation: different pose.'];
  const one = (k: number) =>
    callModel<{ svg: string }>({
      op: `model_4 generate image ${k + 1}/${n}`,
      system: SYSTEM_M4,
      images: [{ name: 'sketch.png', dataUrl: sketch }],
      timeoutMs: 300_000,
      prompt:
        `The attached sketch.png is the conditioning sketch (800×600): the grey silhouette is a real found object, ` +
        `dashed boxes are the layout, dark strokes are the user's rough lines.\n` +
        `Prompt: ${image_prompt}\n\n` +
        `Layout (pixels):\n` +
        (obj ? `- found object: ${px(obj)} → draw this region so it reads as the object's silhouette integrated into the subject; wrap it in <g id="found-object">.\n` : '') +
        layout
          .filter((b) => b.kind === 'element')
          .map((b) => `- "${b.label}": ${px(b)} → wrap its shapes in <g id="el-${b.id}">`)
          .join('\n') +
        `\n\nRequirements: root <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">; white background rect; ` +
        `each element drawn inside its box; follow the user's strokes where present; clear outlines a person can ` +
        `trace by hand; no text, no <image>, no scripts, no external references; under 25 KB. ${variations[k % variations.length]}\n` +
        `Return the SVG markup in the "svg" field.`,
      schema: { type: 'object', properties: { svg: str }, required: ['svg'] },
    }).then((r) => (typeof r.svg === 'string' ? r.svg.trim() : ''));
  const settled = await Promise.allSettled(Array.from({ length: n }, (_, k) => one(k)));
  const ok = settled.filter((s): s is PromiseFulfilledResult<string> => s.status === 'fulfilled').map((s) => s.value);
  if (!ok.length) {
    const first = settled.find((s) => s.status === 'rejected') as PromiseRejectedResult | undefined;
    throw new Error(`model_4 produced no images${first ? `: ${first.reason?.message ?? first.reason}` : ''}`);
  }
  return ok;
}

// ── Process 2: explore alternative associations ───────────────────────────

/** [model_2 generate]~ found_object + association + association_settings + association_variant_settings → association_variants* */
export async function generateAssociationVariants(
  found_object: string,
  association: Association,
  settings: AssociationSettings,
  vs: AssociationVariantSettings,
): Promise<Association[]> {
  const rule =
    vs.vary === 'subject'
      ? `Keep the same kind of component ("${association.component}" or its equivalent) but switch to DIFFERENT subjects.`
      : `Keep the subject "${association.subject}" but let the object become DIFFERENT components of it.`;
  const res = await callModel<{ variants: Association[] }>({
    op: 'model_2 generate association_variants',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `Current idea: the found object becomes "${association.component}" of a ${association.subject}.\n` +
      `Propose ${vs.count} related ideas. ${rule}\n` +
      `Preferred categories: ${settings.categories.length ? settings.categories.join(', ') : 'any'}.` +
      (settings.interests.trim() ? ` Interests: ${settings.interests.trim()}.` : '') +
      `\nEach idea must still exploit the object's real silhouette. Give subject, component and a one-sentence rationale.`,
    schema: {
      type: 'object',
      properties: { variants: { type: 'array', items: assocSchema } },
      required: ['variants'],
    },
  });
  const cur = `${association.subject}|${association.component}`.toLowerCase();
  return validAssociations(res.variants).filter((a) => `${a.subject}|${a.component}`.toLowerCase() !== cur);
}

/** [model_2 select] association_variants_1* → association_variants_2* (drops spatially unsuitable ones) */
export async function selectAssociationVariants(found_object: string, variants: Association[]): Promise<Association[]> {
  if (!variants.length) return [];
  const res = await callModel<{ judgements: Judgement[] }>({
    op: 'model_2 select association_variants',
    system: SYSTEM_M2,
    images: objImage(found_object),
    prompt:
      `Judge whether each idea is SPATIALLY suitable for the object in the image: could the object, at its real ` +
      `size and aspect ratio, occupy the component's position with the rest of the subject drawn around it on a ` +
      `sheet of paper? Penalize components whose expected shape or aspect ratio contradicts the object. ` +
      `fit from 0 (unsuitable) to 1 (very suitable).\n\n` +
      variants.map((c, i) => `${i + 1}. subject: ${c.subject}; component: ${c.component}`).join('\n'),
    schema: judgeSchema,
  });
  return applyJudgements(variants, res.judgements ?? [], 0.5, Math.min(2, variants.length));
}

// ── Process 3: refine visual descriptions ─────────────────────────────────

/** [model_2 modify]~ description_1 + chosen_elements_2 + visual_settings_2 → description (new version) */
export async function refineDescription(
  description: string,
  previous_elements: string[],
  chosen_elements: string[],
  v: VisualSettings,
): Promise<string> {
  const added = chosen_elements.filter((e) => !previous_elements.includes(e));
  const removed = previous_elements.filter((e) => !chosen_elements.includes(e));
  const res = await callModel<{ description: string }>({
    op: 'model_2 modify description',
    system: SYSTEM_M2,
    prompt:
      `Revise this scene description so it reflects the user's changes. Keep the found object's role and ` +
      `position, keep everything else that still applies, 2–3 sentences, 30–70 words.\n\n` +
      `Current description: ${description}\n` +
      `Elements to include (exactly these): ${chosen_elements.join(', ') || '(none)'}\n` +
      (added.length ? `Newly added: ${added.join(', ')}\n` : '') +
      (removed.length ? `Removed (must no longer appear): ${removed.join(', ')}\n` : '') +
      `Mood: ${v.mood}. Composition mode: ${v.composition}.`,
    schema: { type: 'object', properties: { description: str }, required: ['description'] },
  });
  const d = clean(res.description);
  if (!d) throw new Error('model_2 returned an empty description');
  return d;
}
