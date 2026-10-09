// Model steps. One prompt per operation, built only from the representations
// present in the state that precedes the step in design.json.
import { callModel } from './model.js';
import { annotateRegions } from './annotate.js';

export const N_VARIANTS = Number(process.env.N_VARIANTS || 3);
const MAX_CODE_CHARS = 30000;

const clip = (s, n = MAX_CODE_CHARS) => (s && s.length > n ? s.slice(0, n) + '\n<!-- …truncated… -->' : s || '');

/** Context of P2 is the brief r4; context of P4 is the record r15. */
function contextText(ctx) {
  if (typeof ctx === 'string') return `DESIGN BRIEF:\n${ctx}`;
  return [
    `DESIGN BRIEF:\n${ctx.brief}`,
    `REVISION REQUESTED FOR THIS ROUND (round ${ctx.round}):\n${ctx.revision}`,
    ctx.revisionHistory.length > 1
      ? `EARLIER REVISIONS (still apply):\n${ctx.revisionHistory.slice(0, -1).map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '',
    `BASE CODE (the variant the user chose to continue from):\n${clip(ctx.baseCode)}`,
  ].filter(Boolean).join('\n\n');
}

// P1 [model_1 translate]~ : r1 + r2 + r3* -> r4
export async function translateBrief({ request, startCode, imagePaths }) {
  const prompt = [
    'Translate the following inputs into a single design brief for a web page.',
    'The brief must be written prose (120-250 words) that a designer could act on: purpose and audience, page type, sections and content,',
    'visual style (colors, typography, mood, density) taken from the reference images, and anything that must be kept from the existing code.',
    `USER REQUEST:\n${request}`,
    startCode?.trim() ? `EXISTING CODE:\n${clip(startCode)}` : 'EXISTING CODE: (none)',
    imagePaths.length ? `There are ${imagePaths.length} reference image(s). Describe what to borrow from them.` : 'REFERENCE IMAGES: (none)',
  ].join('\n\n');
  const out = await callModel({
    role: 'model_1',
    prompt,
    images: imagePaths,
    schema: { type: 'object', properties: { brief: { type: 'string' } }, required: ['brief'] },
  });
  if (!out.brief || out.brief.trim().length < 20) throw new Error('model_1 returned an empty brief');
  return out.brief.trim();
}

// P2/P4 [model_2 generate]~ : r4 | r15 -> r5*
export async function generateAspects(ctx) {
  const out = await callModel({
    prompt:
      `${contextText(ctx)}\n\nList the 4 to 7 key design aspects this page needs (sections, components, layout and visual style), ` +
      'one short sentence each, concrete enough to search a library of UI patterns with.',
    schema: { type: 'object', properties: { aspects: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 8 } }, required: ['aspects'] },
  });
  const aspects = (out.aspects || []).map((s) => String(s).trim()).filter(Boolean);
  if (aspects.length < 2) throw new Error('model_2 returned too few aspects');
  return aspects;
}

// P2/P4 [model_2 compose]~ : ctx + r5* + r6* -> r7*
export async function composeConcepts(ctx, aspects, patterns) {
  const out = await callModel({
    prompt:
      `${contextText(ctx)}\n\nDESIGN ASPECTS:\n${aspects.map((a) => '- ' + a).join('\n')}\n\n` +
      `MATCHED LIBRARY PATTERNS:\n${patterns.map((p) => `- ${p.name}: ${p.text}`).join('\n')}\n\n` +
      `Compose exactly ${N_VARIANTS} clearly different design concepts for this page by combining the patterns above. ` +
      'Each concept has a short title and a 60-120 word description of layout, sections, color palette and typography. ' +
      'Name which patterns each concept uses.',
    schema: {
      type: 'object',
      properties: {
        concepts: {
          type: 'array',
          minItems: N_VARIANTS,
          maxItems: N_VARIANTS,
          items: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' } }, required: ['title', 'description'] },
        },
      },
      required: ['concepts'],
    },
  });
  const concepts = (out.concepts || []).filter((c) => c?.title && c?.description).slice(0, N_VARIANTS);
  if (!concepts.length) throw new Error('model_2 returned no concepts');
  return concepts.map((c) => `${c.title.trim()} — ${c.description.trim()}`);
}

// P2/P4 [model_2 generate]~ : ctx + r6* + r7(one) -> r8 / r16 (one per concept)
export async function generateCode(ctx, concept, patterns) {
  const out = await callModel({
    prompt:
      `${contextText(ctx)}\n\nLIBRARY PATTERNS IN PLAY:\n${patterns.map((p) => `- ${p.name}`).join('\n')}\n\n` +
      `CONCEPT TO IMPLEMENT:\n${concept}\n\n` +
      'Write one complete, self-contained HTML document implementing this concept for a 1280px wide desktop viewport. ' +
      'Rules: all CSS in a <style> tag; no external resources (no CDN, web fonts, or remote images — use system font stacks, ' +
      'CSS gradients, inline SVG or emoji for imagery); no JavaScript unless essential; realistic copy, no lorem ipsum; alt text on images.',
    schema: { type: 'object', properties: { html: { type: 'string' } }, required: ['html'] },
  });
  return validateHtml(out.html);
}

export function validateHtml(html) {
  html = String(html || '').trim();
  const fenced = html.match(/```(?:html)?\s*([\s\S]*?)```/);
  if (fenced) html = fenced[1].trim();
  if (!/<(html|body)[\s>]/i.test(html)) throw new Error('generated code is not an HTML document');
  return html;
}

// P3/P4 [model_2 compose]~ : ctx + r10 + r11 + r12 + r13 -> r14
export async function composeRevision({ ctx, code, imagePath, imageSize, regions, comment }) {
  const annotated = regions.length ? await annotateRegions(imagePath, regions, imageSize) : imagePath;
  const regionText = regions.length
    ? regions.map((r, i) => `Region ${i + 1}: x=${Math.round(r.x)}, y=${Math.round(r.y)}, width=${Math.round(r.w)}, height=${Math.round(r.h)} (page pixels)`).join('\n')
    : '(no regions marked — the comment applies to the whole page)';
  const out = await callModel({
    prompt:
      `${contextText(ctx)}\n\nCURRENT CODE OF THE SELECTED DESIGN:\n${clip(code)}\n\n` +
      `The screenshot of the selected design is attached; marked regions are drawn as numbered red rectangles.\n` +
      `MARKED REGIONS:\n${regionText}\n\nUSER COMMENT:\n${comment || '(none)'}\n\n` +
      'Compose one precise revision instruction (50-150 words) for the next design round. Identify which elements in the code ' +
      'the regions cover (by section, text or selector), say exactly what to change there, and state what must stay as it is.',
    images: [annotated],
    schema: { type: 'object', properties: { revision: { type: 'string' } }, required: ['revision'] },
  });
  if (!out.revision?.trim()) throw new Error('model_2 returned an empty revision');
  return out.revision.trim();
}
