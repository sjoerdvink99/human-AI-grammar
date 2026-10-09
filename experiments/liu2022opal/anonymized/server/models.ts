// One prompt per model operation in the design. Each builds only from the representations in its preceding state.
import { callModel } from './llm.ts';
import { STYLE_AXES, type ImageMode } from '../shared/types.ts';

const stringList = (min: number, max: number) => ({
  type: 'array',
  items: { type: 'string' },
  minItems: min,
  maxItems: max,
});

const clean = (xs: unknown[]): string[] =>
  [...new Set(xs.filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(Boolean))];

/** Process 1 — [model_1 generate]~ : r1 (source text) → r2 (subjects)* + r3 (tones)*. */
export async function generateKeywords(source: string): Promise<{ subjects: string[]; tones: string[] }> {
  const prompt = `Read the following text and brainstorm keywords for illustrating it.

TEXT:
"""
${source.slice(0, 8000)}
"""

Return:
- "subjects": 8 concrete, depictable subject keywords (people, objects, places, actions, symbols) drawn from the text. 1-4 words each.
- "tones": 8 tone or mood keywords describing how an illustration of this text should feel (e.g. "hopeful", "tense", "nostalgic"). 1-3 words each.`;
  const out = await callModel<{ subjects: string[]; tones: string[] }>('model_1', prompt, {
    type: 'object',
    properties: { subjects: stringList(3, 12), tones: stringList(3, 12) },
    required: ['subjects', 'tones'],
  });
  const subjects = clean(out.subjects ?? []);
  const tones = clean(out.tones ?? []);
  if (!subjects.length || !tones.length) throw new Error('model_1 returned no keywords');
  return { subjects, tones };
}

/** Processes 2 and 3 — [model_1 expand]~ : selected keyword (r4 / r6) → related keywords (r5 / r7)*. */
export async function expandKeyword(keyword: string, kind: 'subject' | 'tone'): Promise<string[]> {
  const what =
    kind === 'subject'
      ? 'concrete, depictable subjects (objects, symbols, scenes, metaphors) that are related to or could visually stand for'
      : 'tones, moods or emotional qualities that are close to, nuance, or intensify';
  const prompt = `Suggest 6 ${what} the keyword "${keyword}". Each 1-4 words. Do not repeat the keyword itself. Return them as "items".`;
  const out = await callModel<{ items: string[] }>('model_1', prompt, {
    type: 'object',
    properties: { items: stringList(3, 10) },
    required: ['items'],
  });
  const items = clean(out.items ?? []).filter((s) => s.toLowerCase() !== keyword.toLowerCase());
  if (!items.length) throw new Error('model_1 returned no expansions');
  return items;
}

/** Process 8 — [model_1 generate]~ : r21 (style names)* + r22 (per-style instructions)* → r23 (descriptions)*. */
export async function describeStyles(instructions: string[]): Promise<string[]> {
  const prompt = `Carry out each numbered instruction below. Return "descriptions": an array with exactly one answer per instruction, in the same order.

${instructions.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
  const out = await callModel<{ descriptions: string[] }>(
    'model_1',
    prompt,
    {
      type: 'object',
      properties: { descriptions: stringList(instructions.length, instructions.length) },
      required: ['descriptions'],
    },
    300_000,
  );
  if (!Array.isArray(out.descriptions) || out.descriptions.length !== instructions.length)
    throw new Error('model_1 returned the wrong number of style descriptions');
  return out.descriptions.map((d) => String(d).trim());
}

/** Processes 8, 9, 10 — [model_2 translate] : texts → numeric style vectors (r25 / r27 / r31). */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const prompt = `Score each text on these ${STYLE_AXES.length} visual-style axes, each from 0.0 to 1.0, describing the look an image matching the text would have:
${STYLE_AXES.map((a, i) => `${i}. ${a}`).join('\n')}

TEXTS:
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Return "vectors": one array of exactly ${STYLE_AXES.length} numbers per text, in the same order as the texts.`;
  const out = await callModel<{ vectors: number[][] }>(
    'model_2',
    prompt,
    {
      type: 'object',
      properties: {
        vectors: {
          type: 'array',
          minItems: texts.length,
          maxItems: texts.length,
          items: {
            type: 'array',
            minItems: STYLE_AXES.length,
            maxItems: STYLE_AXES.length,
            items: { type: 'number', minimum: 0, maximum: 1 },
          },
        },
      },
      required: ['vectors'],
    },
    300_000,
  );
  const vs = out.vectors;
  if (!Array.isArray(vs) || vs.length !== texts.length) throw new Error('model_2 returned the wrong number of vectors');
  return vs.map((v) => {
    if (!Array.isArray(v) || v.length !== STYLE_AXES.length) throw new Error('model_2 returned a malformed vector');
    return v.map((x) => Math.min(1, Math.max(0, Number(x) || 0)));
  });
}

/** Processes 4–7, 11–16 — [model_3 generate]~ : an instruction (prompt) or a passage → an image (SVG). */
export async function generateImage(input: string, mode: ImageMode): Promise<string> {
  const task =
    mode === 'passage'
      ? `Create an illustration for the following passage of text. Choose the most evocative scene or symbol in it.\n\nPASSAGE:\n"""\n${input.slice(0, 4000)}\n"""`
      : `Create an illustration for this image prompt: "${input}"`;
  const prompt = `${task}

Draw it as a single self-contained SVG:
- root element <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
- fill the whole canvas with a background; use shapes, gradients and paths to make a rich, finished-looking picture that clearly reflects the prompt's subject, mood and style
- no text elements, no <script>, no external references, no <image> or <foreignObject>
- keep it under 12 KB
Return it as "svg".`;
  const out = await callModel<{ svg: string }>(
    'model_3',
    prompt,
    { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
    240_000,
  );
  return sanitizeSvg(out.svg);
}

/** Validation of generated visual output: must be a single SVG; strip anything active. */
export function sanitizeSvg(raw: string): string {
  const start = raw.indexOf('<svg');
  const end = raw.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('model_3 did not return an SVG');
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#)[^"']*(["'])/gi, '$1#$2');
  if (!/xmlns=/.test(svg.slice(0, 200))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
