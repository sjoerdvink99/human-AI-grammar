// One prompt per model operation, built only from the representations in the preceding state.
import { callValidated } from './llm.js';
import {
  sanitizeSvg, validateAssociations, validateLayout, validatePolygon, validateSelection, validateTexts, validateVectors,
} from './validate.js';
import { CANVAS } from '../src/types.js';
import type {
  Association, AssociationSettings, Box, Click, FoundObject, Layout, Style, VariantSettings, VisualSettings,
} from '../src/types.js';

// ---------- shared schema helpers ----------
const str = { type: 'string' };
const num = { type: 'number' };
const obj = (properties: Record<string, object>, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const arr = (items: object) => ({ type: 'array', items });
const textsSchema = obj({ items: arr(str) });
const assocSchema = obj({ associations: arr(obj({ concept: str, basis: { type: 'string', enum: ['shape', 'function', 'meaning'] }, rationale: str })) });
const keepSchema = obj({ keep: arr(obj({ id: str, score: num, reason: str })) });
const svgSchema = obj({ svg: str });

// ---------- system prompts: one per model role ----------
const SYS = {
  model_1: 'You are an image segmentation model. You look at an image file and return the outline polygon of the object at a given point, in pixel coordinates. Always read the image file first. Answer only with the structured output.',
  model_2: 'You are a creative assistant for illustrators who turn everyday found objects into drawings, where the real object becomes part of a drawn scene (e.g. a leaf becomes a fish’s body). You are concrete, visual and drawable. Answer only with the structured output.',
  model_3: 'You are a text embedding model. For each input text you output a numeric vector on the given fixed semantic axes, each value between 0 and 1. Be consistent across texts. Answer only with the structured output.',
  model_4: `You are an image generation model that outputs SVG illustrations. You produce a single complete, self-contained SVG with viewBox="0 0 ${CANVAS} ${CANVAS}", using only basic shapes, paths, gradients and groups — no text, no external images, no scripts. Answer only with the structured output.`,
  model_5: `You are an image-to-sketch model. You convert an SVG illustration into a clean pencil line drawing SVG: outlines and a little hatching only, no fills (fill="none"), dark grey strokes (#333 to #777) of varying width, same viewBox="0 0 ${CANVAS} ${CANVAS}" and composition. Answer only with the structured output.`,
};

const describeObject = (fo: FoundObject) => `The found object is "${fo.label}" (image file ./found_object.png, a cut-out on a transparent background, ${fo.width}×${fo.height}px).`;
const fmtAssoc = (a: Association) => `"${a.concept}" (${a.basis} association: ${a.rationale})`;
const fmtLayout = (layout: Layout) => layout.map((b) => `- ${b.isObject ? 'FOUND OBJECT (the real photo will be pasted here)' : b.label}: x=${Math.round(b.x)} y=${Math.round(b.y)} w=${Math.round(b.w)} h=${Math.round(b.h)}`).join('\n');

// ---------- P1: model_1 extract ----------
export async function segment(body: { photo: { dataUrl: string; width: number; height: number }; markedPhoto: string; click: Click }) {
  const { photo, click } = body;
  return callValidated(
    {
      role: 'model_1',
      system: SYS.model_1,
      images: [{ name: 'photo.png', dataUrl: body.markedPhoto }],
      prompt: `Read the image ./photo.png (${photo.width}×${photo.height} px). The user clicked at pixel (${Math.round(click.x)}, ${Math.round(click.y)}), marked with a magenta crosshair. Identify the single physical object under that point and return:
- label: a short name for the object (1–3 words)
- polygon: 16–48 points in pixel coordinates (origin top-left) tracing the object's outer boundary tightly, in order around the object. Do not include the crosshair or the background.`,
      schema: obj({ label: str, polygon: arr(obj({ x: num, y: num })) }),
    },
    (raw: { label?: string; polygon?: { x: number; y: number }[] }) => validatePolygon(raw, photo.width, photo.height, click),
  );
}

// ---------- P1: model_2 generate association_candidates ----------
export async function associationCandidates(body: { foundObject: FoundObject; settings: AssociationSettings }) {
  const { foundObject, settings } = body;
  const n = settings.count * 2;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }],
      prompt: `Read ./found_object.png. ${describeObject(foundObject)}
Generate ${n} different associations: things this object could become in a drawing.
Basis: ${settings.basis === 'any' ? 'mix shape (looks like), function (is used like) and meaning (symbolises)' : `only "${settings.basis}" associations`}.
${settings.theme ? `Theme to lean towards: ${settings.theme}.` : ''}
Each association: concept (a short noun phrase), basis (shape|function|meaning), rationale (one sentence explaining the link, referring to visible properties of this object).`,
      schema: assocSchema,
    },
    (raw: { associations?: Partial<Association>[] }) => validateAssociations(raw, settings, 'c', Math.min(3, n)),
  );
}

// ---------- P1 / P2: model_2 select ----------
export async function selectAssociations(body: { foundObject: FoundObject; settings: AssociationSettings | VariantSettings; candidates: Association[]; count: number }) {
  const { foundObject, candidates, count } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }],
      prompt: `Read ./found_object.png. ${describeObject(foundObject)}
Settings: ${JSON.stringify(body.settings)}
Candidate associations:
${candidates.map((c) => `${c.id}: ${fmtAssoc(c)}`).join('\n')}

Keep the best ${count}: those most clearly grounded in this object's visible features, most surprising, and easiest to draw around the object, while keeping variety. Give each a score 0–10 and a short reason. Return them best first, using the ids above.`,
      schema: keepSchema,
    },
    (raw: { keep?: { id: string; score?: number; reason?: string }[] }) => validateSelection(raw, candidates, count),
  );
}

// ---------- P2: model_2 generate association_variants ----------
export async function associationVariants(body: { foundObject: FoundObject; association: Association; associationSettings: AssociationSettings; variantSettings: VariantSettings }) {
  const { foundObject, association, variantSettings: vs } = body;
  const n = vs.count * 2;
  const dir = { closer: 'very close to the original (same idea, different twist)', further: 'more distant and unexpected', funnier: 'funnier and more absurd', 'more poetic': 'more poetic and emotional' }[vs.direction];
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }],
      prompt: `Read ./found_object.png. ${describeObject(foundObject)}
Current association: ${fmtAssoc(association)}. Original settings: ${JSON.stringify(body.associationSettings)}.
Generate ${n} variants of this association that are ${dir}. ${vs.note ? `User note: ${vs.note}.` : ''}
Each: concept, basis (shape|function|meaning), rationale (one sentence). Do not repeat "${association.concept}".`,
      schema: assocSchema,
    },
    (raw: { associations?: Partial<Association>[] }) =>
      validateAssociations(raw, { basis: 'any' }, 'v', 2).filter((a) => a.concept.toLowerCase() !== association.concept.toLowerCase()),
  );
}

// ---------- P1: model_2 generate description_candidates ----------
export async function descriptionCandidates(body: { foundObject: FoundObject; association: Association; visualSettings: VisualSettings }) {
  const { foundObject, association, visualSettings: v } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }],
      prompt: `Read ./found_object.png. ${describeObject(foundObject)}
Association: ${fmtAssoc(association)}.
Visual settings: tone ${v.tone}; scene ${v.scene || 'free'}; complexity ${v.complexity}; perspective ${v.perspective}.
Write 8 distinct visual descriptions (2–3 sentences each) of a drawing in which the real ${foundObject.label} plays the role of "${association.concept}" and a few hand-drawn elements around it complete the picture. Name the concrete drawn elements and where they sit relative to the object. Make the 8 descriptions differ in scene, composition and mood.`,
      schema: textsSchema,
    },
    (raw: { items?: string[] }) => validateTexts(raw, 4, 8),
  );
}

// ---------- P1: model_3 translate → description_embeddings ----------
export const EMBEDDING_AXES = [
  'humorous', 'poetic', 'surreal', 'dramatic', 'calm', 'energetic', 'nature', 'urban', 'domestic', 'fantasy',
  'people present', 'animals present', 'vehicles/machines', 'food', 'weather/sky', 'water', 'night', 'many elements',
  'minimal', 'close-up', 'wide scene', 'object is a body/character', 'object is a place/structure', 'object is a tool/prop',
];
export async function embed(body: { texts: string[] }) {
  const { texts } = body;
  return callValidated(
    {
      role: 'model_3',
      system: SYS.model_3,
      prompt: `Axes (in order): ${EMBEDDING_AXES.map((a, i) => `${i}:${a}`).join(', ')}.
Texts:
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Return "vectors": one vector of ${EMBEDDING_AXES.length} numbers in [0,1] per text, in order.`,
      schema: obj({ vectors: arr(arr(num)) }),
    },
    (raw: { vectors?: number[][] }) => validateVectors(raw, texts.length, EMBEDDING_AXES.length),
  );
}

// ---------- P1: model_2 extract elements ----------
export async function extractElements(body: { visualDescriptions: string[] }) {
  const { visualDescriptions } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      prompt: `For each description, list the concrete drawable elements it mentions (short noun phrases, 1–4 words, excluding the found object itself).
${visualDescriptions.map((d, i) => `[${i}] ${d}`).join('\n')}
Return "lists": one array of element strings per description, in order.`,
      schema: obj({ lists: arr(arr(str)) }),
    },
    (raw: { lists?: string[][] }) => {
      const lists = raw.lists ?? [];
      if (lists.length !== visualDescriptions.length) throw new Error(`expected ${visualDescriptions.length} lists`);
      return lists.map((l) => validateTexts({ items: l }, 1, 10, 60));
    },
  );
}

// ---------- P1: model_2 expand → suggested_elements ----------
export async function expandElements(body: { foundObject: FoundObject; association: Association; visualSettings: VisualSettings; visualDescriptions: string[]; elements: string[] }) {
  const { foundObject, association, visualSettings, visualDescriptions, elements } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      prompt: `${describeObject(foundObject)} It becomes "${association.concept}". Visual settings: ${JSON.stringify(visualSettings)}.
Descriptions considered:
${visualDescriptions.map((d) => `- ${d}`).join('\n')}
Elements already extracted: ${elements.join(', ')}.
Suggest 8 additional drawable elements (1–4 words each) that would enrich these drawings and are NOT already in the list.`,
      schema: textsSchema,
    },
    (raw: { items?: string[] }) => validateTexts(raw, 3, 8, 60).filter((s) => !elements.map((e) => e.toLowerCase()).includes(s.toLowerCase())),
  );
}

// ---------- P3: model_2 modify (elements + settings) ----------
export async function modifyElements(body: { description: string; chosenElements: string[]; visualSettings: VisualSettings }) {
  const { description, chosenElements, visualSettings } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      prompt: `Drawing description: ${description}
The user edited the element list and the visual settings:
elements: ${JSON.stringify(chosenElements)}
visual settings: ${JSON.stringify(visualSettings)}
Revise the element list so every element is a concrete, drawable noun phrase (1–4 words) that fits the description and the settings: keep the user's intent, fix vague or duplicate items, and adjust wording to the tone/scene. Keep about the same number of elements. Also return the visual settings, correcting only invalid values (tone ∈ playful|poetic|surreal|dramatic, complexity ∈ minimal|moderate|rich, perspective ∈ front|side|top-down|any).`,
      schema: obj({
        elements: arr(str),
        visualSettings: obj({ tone: { type: 'string', enum: ['playful', 'poetic', 'surreal', 'dramatic'] }, scene: str, complexity: { type: 'string', enum: ['minimal', 'moderate', 'rich'] }, perspective: { type: 'string', enum: ['front', 'side', 'top-down', 'any'] } }),
      }),
    },
    (raw: { elements?: string[]; visualSettings?: VisualSettings }) => ({
      elements: validateTexts({ items: raw.elements }, 1, 12, 60),
      visualSettings: { ...visualSettings, ...(raw.visualSettings ?? {}) },
    }),
  );
}

// ---------- P1: model_2 generate layout ----------
export async function layout(body: { foundObject: FoundObject; description: string; chosenElements: string[]; objectBox: Box }) {
  const { foundObject, description, chosenElements, objectBox } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }],
      prompt: `Read ./found_object.png. ${describeObject(foundObject)}
Canvas: ${CANVAS}×${CANVAS} px, origin top-left. The found object is fixed at x=${Math.round(objectBox.x)} y=${Math.round(objectBox.y)} w=${Math.round(objectBox.w)} h=${Math.round(objectBox.h)}.
Drawing: ${description}
Place a bounding box for each element so the drawing reads well and the elements attach to or interact with the object as described: ${chosenElements.map((e) => `"${e}"`).join(', ')}.
Return "boxes" with label (exactly the element text), x, y, w, h in canvas pixels.`,
      schema: obj({ boxes: arr(obj({ label: str, x: num, y: num, w: num, h: num })) }),
    },
    (raw: { boxes?: { label: string; x: number; y: number; w: number; h: number }[] }) => validateLayout(raw, chosenElements, objectBox),
  );
}

// ---------- P1: model_2 compose image_prompt ----------
export async function composePrompt(body: { foundObject: FoundObject; description: string; chosenElements: string[]; layout: Layout; sketchPng: string; style: Style }) {
  const { foundObject, description, chosenElements, layout: lay, style } = body;
  return callValidated(
    {
      role: 'model_2',
      system: SYS.model_2,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }, { name: 'sketch.png', dataUrl: body.sketchPng }],
      prompt: `Read ./found_object.png and ./sketch.png (the user's rough sketch on a ${CANVAS}×${CANVAS} canvas; it may be empty).
${describeObject(foundObject)}
Description: ${description}
Elements: ${chosenElements.join(', ')}
Layout:
${fmtLayout(lay)}
Style: medium ${style.medium}; palette ${style.palette}; line weight ${style.lineWeight}; ${style.notes}
Compose one image-generation prompt (one paragraph, 60–140 words) for an illustration that follows the layout and the sketch. State that the found-object region holds the ${foundObject.label} (it will be pasted in later, so drawn elements must connect to its outline there). Mention style, composition and each element with its position.`,
      schema: obj({ prompt: str }),
    },
    (raw: { prompt?: string }) => {
      const p = (raw.prompt ?? '').trim();
      if (p.length < 40) throw new Error('prompt too short');
      return p;
    },
  );
}

// ---------- P1 / P4: model_4 generate image_candidates (one call per candidate) ----------
export async function generateImage(body: { foundObject: FoundObject; layout: Layout; sketchPng: string; imagePrompt: string; variant: number; of: number }) {
  const { foundObject, layout: lay, imagePrompt, variant, of } = body;
  const obj_ = lay.find((b) => b.isObject);
  return callValidated(
    {
      role: 'model_4',
      system: SYS.model_4,
      images: [{ name: 'found_object.png', dataUrl: foundObject.dataUrl }, { name: 'sketch.png', dataUrl: body.sketchPng }],
      prompt: `Read ./found_object.png and ./sketch.png (user sketch, ${CANVAS}×${CANVAS}).
Prompt: ${imagePrompt}
Layout (canvas px):
${fmtLayout(lay)}
${obj_ ? `Inside the FOUND OBJECT box draw only a light silhouette of the ${foundObject.label}; the photo will cover it. Drawn elements must touch its edges where they connect.` : ''}
This is variant ${variant + 1} of ${of}: interpret the prompt in your own way (vary details, poses and colours) while respecting the layout.
Return "svg": the complete SVG markup.`,
      schema: svgSchema,
    },
    (raw: { svg?: string }) => sanitizeSvg(raw.svg ?? ''),
  );
}

// ---------- P1: model_5 translate → pencil_sketch ----------
export async function pencil(body: { referenceSvg: string }) {
  return callValidated(
    {
      role: 'model_5',
      system: SYS.model_5,
      prompt: `Convert this illustration into a pencil line drawing that an artist could trace. Keep every element's position and outline; drop colour and fills; add light hatching for shading.
${body.referenceSvg}
Return "svg": the complete SVG markup.`,
      schema: svgSchema,
    },
    (raw: { svg?: string }) => sanitizeSvg(raw.svg ?? ''),
  );
}

export const OPS: Record<string, (body: never) => Promise<unknown>> = {
  segment, associationCandidates, selectAssociations, associationVariants, descriptionCandidates, embed,
  extractElements, expandElements, modifyElements, layout, composePrompt, generateImage, pencil,
};
