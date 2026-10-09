// Model steps. One prompt per operation, built only from the representations in the
// preceding state of the design. All calls go through callModel() (model.ts).
import { z } from 'zod';
import { callModel } from './model.ts';
import { ASPECTS, type Aspect, type Attribute, type KeywordCandidate, type LibraryItem } from '../../shared/types.ts';

// ---------------------------------------------------------------- P1 model_1 extract
/** r1 (records) → r3_1 raw concept keywords per item. */
export async function extractKeywords(items: LibraryItem[]): Promise<{ itemId: string; keywords: string[] }[]> {
  const out = await callModel({
    role: 'model_1 extract',
    system: 'You index a library of visual design references. You extract short concept keywords (1-3 words) that a designer could use to search for inspiration: subjects, themes, visual styles, colors, shapes, moods, techniques. Output only JSON.',
    prompt: `For each library record, extract 5 to 8 concept keywords from its fields.\n\nRecords:\n${JSON.stringify(items.map(({ id, title, description, medium, year }) => ({ id, title, description, medium, year })), null, 1)}`,
    jsonSchema: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'object', properties: { itemId: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } }, required: ['itemId', 'keywords'] } } },
      required: ['items'],
    },
    validate: z.object({ items: z.array(z.object({ itemId: z.string(), keywords: z.array(z.string()) })) }),
  });
  const ids = new Set(items.map((i) => i.id));
  return out.items.filter((r) => ids.has(r.itemId));
}

// ---------------------------------------------------------------- P1 model_1 modify~
/** r3_2 → r3_3: merge synonyms and variants into canonical keywords. */
export async function normalizeKeywords(keywords: KeywordCandidate[]): Promise<KeywordCandidate[]> {
  const out = await callModel({
    role: 'model_1 modify',
    system: 'You clean a vocabulary of design concept keywords. Merge synonyms, plural/singular forms and near-duplicates into one canonical lower-case keyword (1-3 words). Keep distinct concepts separate. Every input keyword must appear in exactly one group. Output only JSON.',
    prompt: `Keywords:\n${keywords.map((k) => k.keyword).join('\n')}`,
    jsonSchema: {
      type: 'object',
      properties: { groups: { type: 'array', items: { type: 'object', properties: { canonical: { type: 'string' }, members: { type: 'array', items: { type: 'string' } } }, required: ['canonical', 'members'] } } },
      required: ['groups'],
    },
    validate: z.object({ groups: z.array(z.object({ canonical: z.string().min(1), members: z.array(z.string()) })) }),
  });
  // Validate: rebuild item links from the known inputs only; keywords the model dropped are kept as-is.
  const byKw = new Map(keywords.map((k) => [k.keyword, k]));
  const used = new Set<string>();
  const merged = new Map<string, Set<string>>();
  for (const g of out.groups) {
    const canonical = g.canonical.toLowerCase().trim();
    for (const m of [...g.members, g.canonical]) {
      const src = byKw.get(m.toLowerCase().trim());
      if (!src || used.has(src.keyword)) continue;
      used.add(src.keyword);
      if (!merged.has(canonical)) merged.set(canonical, new Set());
      src.itemIds.forEach((id) => merged.get(canonical)!.add(id));
    }
  }
  for (const k of keywords) if (!used.has(k.keyword)) merged.set(k.keyword, new Set(k.itemIds));
  return [...merged.entries()]
    .map(([keyword, ids]) => ({ keyword, itemIds: [...ids], count: ids.size }))
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword));
}

// ---------------------------------------------------------------- P2 model_2 translate
/** r7 (selected node text) → r8 relevance vector over the r4 concept keywords. */
export async function translateToConceptVector(text: string, conceptLabels: string[]): Promise<number[]> {
  const out = await callModel({
    role: 'model_2 translate',
    system: 'You map a design idea into a fixed concept space. For each concept, give a relevance score between 0 and 1 for how strongly the idea relates to it (literal, thematic, visual or associative). Output only JSON, one score per concept, in the given order.',
    prompt: `Idea: "${text}"\n\nConcepts (${conceptLabels.length}):\n${conceptLabels.map((c, i) => `${i}. ${c}`).join('\n')}`,
    jsonSchema: { type: 'object', properties: { scores: { type: 'array', items: { type: 'number' } } }, required: ['scores'] },
    validate: z.object({ scores: z.array(z.number()) }),
  });
  const v = conceptLabels.map((_, i) => Math.min(1, Math.max(0, out.scores[i] ?? 0)));
  return v;
}

// ---------------------------------------------------------------- P2 model_3 expand~
/** r9 matched concepts + r7 selected node (+ its path in r6) → r10 new idea phrases. */
export async function expandIdeas(args: { selected: string; path: string[]; concepts: string[]; siblings: string[] }): Promise<string[]> {
  const out = await callModel({
    role: 'model_3 expand',
    system: 'You help a designer brainstorm in a mind map. Given a selected node, its path from the root brief, and related concepts from a reference library, propose new child ideas: concrete, visual, varied directions (themes, metaphors, motifs, styles). Each idea is 2-6 words. Do not repeat existing nodes. Output only JSON.',
    prompt: `Path from root: ${args.path.join(' → ')}\nSelected node: "${args.selected}"\nRelated library concepts: ${args.concepts.join(', ') || '(none)'}\nExisting children: ${args.siblings.join(', ') || '(none)'}\n\nPropose 5 child ideas.`,
    jsonSchema: { type: 'object', properties: { ideas: { type: 'array', items: { type: 'string' } } }, required: ['ideas'] },
    validate: z.object({ ideas: z.array(z.string()) }),
  });
  const seen = new Set(args.siblings.map((s) => s.toLowerCase()));
  return out.ideas
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter((s) => s.length > 0 && s.length <= 60 && !seen.has(s.toLowerCase()))
    .slice(0, 6);
}

// ---------------------------------------------------------------- P3/P5 model_4 extract~
const attributeSchema = z.object({ aspect: z.enum(ASPECTS), value: z.string().min(1).max(80) });

/** r13 / r22 selected images → r14 / r23 design attribute records, one list per image. */
export async function extractAttributes(imagePaths: string[]): Promise<Attribute[][]> {
  const out = await callModel({
    role: 'model_4 extract',
    system: `You are a visual design analyst. For each image, extract reusable design attributes, each a short phrase (2-8 words) tagged with one aspect from: ${ASPECTS.join(', ')}. Give 4-6 attributes per image covering different aspects. Describe what is visible, not the title. Output only JSON.`,
    prompt: `Analyse ${imagePaths.length} image(s). Return "images" with one entry per image, in order.`,
    imagePaths,
    jsonSchema: {
      type: 'object',
      properties: {
        images: {
          type: 'array',
          items: { type: 'object', properties: { attributes: { type: 'array', items: { type: 'object', properties: { aspect: { type: 'string', enum: [...ASPECTS] }, value: { type: 'string' } }, required: ['aspect', 'value'] } } }, required: ['attributes'] },
        },
      },
      required: ['images'],
    },
    validate: z.object({ images: z.array(z.object({ attributes: z.array(attributeSchema) })) }),
  });
  return imagePaths.map((_, i) => out.images[i]?.attributes ?? []);
}

// ---------------------------------------------------------------- P4 model_3 compose~
/** r16 recipe + r6 mind map → r17 image-generation prompt. */
export async function composePrompt(args: { recipe: Attribute[]; brief: string; ideas: string[] }): Promise<string> {
  const out = await callModel({
    role: 'model_3 compose',
    system: 'You write prompts for an image generator that makes poster-style graphic designs. Combine the design brief, chosen mind-map ideas and design attributes into one coherent prompt of 1-3 sentences (max 70 words), naming subject, composition, color palette, style and mood. Output only JSON.',
    prompt: `Design brief: ${args.brief || '(none)'}\nMind-map ideas: ${args.ideas.join('; ') || '(none)'}\nDesign attributes:\n${args.recipe.map((a) => `- ${a.aspect}: ${a.value}`).join('\n') || '(none)'}`,
    jsonSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
    validate: z.object({ prompt: z.string().min(5).max(800) }),
  });
  return unwrapField(out.prompt, 'prompt');
}

/** Validation: models sometimes nest the JSON object inside the string field; unwrap it. */
export function unwrapField(value: string, field: string): string {
  let s = value.trim();
  for (let i = 0; i < 2 && s.startsWith('{'); i++) {
    try {
      const inner = JSON.parse(s);
      if (typeof inner?.[field] !== 'string') break;
      s = inner[field].trim();
    } catch {
      const m = s.match(new RegExp(`^\\{\\s*"${field}"\\s*:\\s*"([\\s\\S]*)"\\s*\\}?$`));
      if (!m) break;
      s = m[1].trim();
    }
  }
  return s;
}

// ---------------------------------------------------------------- P4/P7 model_5 generate~
/** r18 prompt → one r19 image (SVG). Called several times in parallel for a set of candidates. */
export async function generateImage(prompt: string, variant: number): Promise<string> {
  const out = await callModel({
    role: 'model_5 generate',
    system: 'You are an image generator that outputs a single self-contained SVG poster, 300x400 (viewBox="0 0 300 400"). Use only basic shapes, paths, gradients and text. No scripts, no external references, no embedded raster images. Keep it under 6000 characters. Output only JSON.',
    prompt: `Prompt: ${prompt}\n\nThis is variation #${variant + 1}; make it visibly different in composition from other variations while following the prompt.`,
    jsonSchema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] },
    validate: z.object({ svg: z.string().min(40) }),
    timeoutMs: 300_000,
  });
  return sanitizeSvg(out.svg);
}

export function sanitizeSvg(svg: string): string {
  let s = svg.trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('model_5 generate: output is not an SVG');
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/(href\s*=\s*["'])(?!#)[^"']*(["'])/gi, '$1#$2');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(s)) s = s.replace('<svg', '<svg viewBox="0 0 300 400"');
  return s;
}

// ---------------------------------------------------------------- P6/P7 model_6 translate
/** Named descriptor dimensions that make up the shared image/text embedding space of model_6. */
export const DIMENSIONS: Record<Aspect | 'overall', string[]> = {
  overall: ['warm colors', 'cool colors', 'dark tones', 'bright saturated color', 'geometric shapes', 'organic curves', 'text or letters', 'landscape or nature', 'circles or round forms', 'lines or stripes', 'dense detail', 'empty space', 'energetic', 'calm', 'retro', 'futuristic'],
  color: ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'black', 'white', 'saturated', 'pastel', 'dark', 'high contrast'],
  composition: ['centered', 'symmetric', 'diagonal', 'grid', 'layered', 'scattered', 'horizontal bands', 'vertical bands', 'large focal shape', 'negative space', 'dense', 'framed'],
  style: ['geometric', 'organic', 'minimal', 'typographic', 'illustrative', 'retro', 'pop art', 'modernist', 'glitch or digital', 'hand-made', 'photographic', 'abstract'],
  mood: ['calm', 'energetic', 'playful', 'serious', 'nostalgic', 'mysterious', 'warm', 'cold', 'urgent', 'joyful', 'melancholic', 'elegant'],
  subject: ['people', 'nature', 'landscape', 'sky or space', 'water', 'city or architecture', 'music', 'food', 'sport', 'technology', 'abstract forms', 'text message'],
  typography: ['no text', 'large headline', 'small text', 'sans-serif', 'serif', 'heavy weight', 'letters as shapes', 'stacked text', 'centered text', 'corner text'],
};

/** Images and/or texts → numeric vectors over the dimensions of one aspect (0..1 each). */
export async function embed(args: { aspect: Aspect | 'overall'; imagePaths: string[]; texts?: string[] }): Promise<{ images: number[][]; texts: number[][] }> {
  const dims = DIMENSIONS[args.aspect];
  const texts = args.texts ?? [];
  const out = await callModel({
    role: 'model_6 translate',
    system: `You are an embedding model. You map images and text phrases into the same space: for every dimension, give a score between 0 and 1 for how strongly the item expresses it. Score images by what is visibly there; score text by what it asks to see. Each vector has exactly ${dims.length} numbers in dimension order. Output only JSON.`,
    prompt: `Aspect: ${args.aspect}\nDimensions (in order):\n${dims.map((d, i) => `${i}. ${d}`).join('\n')}\n\nNumber of images: ${args.imagePaths.length}${texts.length ? `\nText phrases:\n${texts.map((t, i) => `${i + 1}. "${t}"`).join('\n')}` : ''}\n\nReturn "images" (one vector per image, in order) and "texts" (one vector per phrase, in order).`,
    imagePaths: args.imagePaths,
    jsonSchema: {
      type: 'object',
      properties: { images: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, texts: { type: 'array', items: { type: 'array', items: { type: 'number' } } } },
      required: ['images', 'texts'],
    },
    validate: z.object({ images: z.array(z.array(z.number())), texts: z.array(z.array(z.number())) }),
    timeoutMs: 400_000,
  });
  const fix = (v: number[] | undefined) => dims.map((_, i) => Math.min(1, Math.max(0, v?.[i] ?? 0)));
  if (out.images.length < args.imagePaths.length) throw new Error(`model_6 translate: expected ${args.imagePaths.length} image vectors, got ${out.images.length}`);
  return { images: args.imagePaths.map((_, i) => fix(out.images[i])), texts: texts.map((_, i) => fix(out.texts[i])) };
}
