// Processes 4, 5 and 6: recombination with / without a reference arrangement, and more sketches.
import { randomUUID } from 'node:crypto';
import type { Arrangement, Box, Draft, Idea, IdeaResult, Layout, MergeResult, MoreSketchesResult, PlacedObject } from '../shared/types.ts';
import { callModel } from './model.ts';
import { clampBox, tool3Expand, tool3Select } from './tools.ts';
import type { StepTracker } from './jobs.ts';
import { validateSvg } from './validate.ts';

const BOX_SCHEMA = {
  type: 'object',
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
  required: ['x', 'y', 'w', 'h'],
};

function canvasSize(aspect: number) {
  const a = Math.min(Math.max(aspect || 1, 0.5), 2);
  return a >= 1 ? { width: 512, height: Math.round(512 / a) } : { width: Math.round(512 * a), height: 512 };
}

/** model_4 generate~: three distinct design ideas (description + object list) from the merge keywords. */
export async function model4GenerateIdeas(mergeKeywords: string[], boxCount?: number): Promise<Idea[]> {
  const objectRule = boxCount
    ? `Each object list must contain between 1 and ${boxCount} concrete, drawable objects (the layout has ${boxCount} slots).`
    : 'Each object list must contain 2 to 5 concrete, drawable objects.';
  const prompt =
    `Recombine these keywords into three distinct graphic design ideas:\n${mergeKeywords.map((k) => `- ${k}`).join('\n')}\n\n` +
    'Each idea is a short description (1-2 sentences) of a single image that merges several of the keywords in a fresh way, plus the ' +
    `list of objects that appear in it. The three ideas must take clearly different approaches. ${objectRule}`;
  return callModel(
    {
      role: 'model_4',
      prompt,
      schema: {
        type: 'object',
        properties: {
          ideas: {
            type: 'array',
            minItems: 3,
            maxItems: 3,
            items: {
              type: 'object',
              properties: { description: { type: 'string' }, objects: { type: 'array', items: { type: 'string' } } },
              required: ['description', 'objects'],
            },
          },
        },
        required: ['ideas'],
      },
    },
    (raw) => {
      const ideas: Idea[] = (raw.ideas ?? [])
        .map((i: Idea) => ({
          description: String(i.description ?? '').trim(),
          objects: [...new Set((i.objects ?? []).map((o) => String(o).trim().toLowerCase()).filter(Boolean))].slice(0, boxCount ?? 5),
        }))
        .filter((i: Idea) => i.description && i.objects.length);
      const distinct = new Set(ideas.map((i) => i.description.toLowerCase()));
      if (ideas.length !== 3 || distinct.size !== 3) throw new Error('model_4: expected three distinct ideas');
      return ideas;
    },
  );
}

/** model_4 match: assign an idea's objects to the boxes of a layout. */
export async function model4Match(idea: Idea, boxes: Box[]): Promise<PlacedObject[]> {
  const prompt =
    `Design idea: ${idea.description}\nObjects: ${idea.objects.join(', ')}\n\nLayout slots (normalized x, y, w, h; origin top-left):\n` +
    boxes.map((b, i) => `${i}: x=${b.x.toFixed(2)} y=${b.y.toFixed(2)} w=${b.w.toFixed(2)} h=${b.h.toFixed(2)}`).join('\n') +
    '\n\nAssign each object to the slot where it fits the idea best (consider size, position, foreground/background). ' +
    'Each slot holds at most one object; every object should get a slot if there are enough slots.';
  return callModel(
    {
      role: 'model_4',
      prompt,
      schema: {
        type: 'object',
        properties: {
          assignments: {
            type: 'array',
            items: { type: 'object', properties: { object: { type: 'string' }, slot: { type: 'integer' } }, required: ['object', 'slot'] },
          },
        },
        required: ['assignments'],
      },
    },
    (raw) => {
      const usedSlots = new Set<number>();
      const usedObjects = new Set<string>();
      const placed: PlacedObject[] = [];
      for (const a of raw.assignments ?? []) {
        const obj = String(a.object ?? '').trim().toLowerCase();
        const slot = Number(a.slot);
        if (!idea.objects.includes(obj) || usedObjects.has(obj) || !(slot >= 0 && slot < boxes.length) || usedSlots.has(slot)) continue;
        usedSlots.add(slot);
        usedObjects.add(obj);
        placed.push({ label: obj, ...boxes[slot] });
      }
      if (!placed.length) throw new Error('model_4 match: no valid assignment');
      return placed;
    },
  );
}

/** model_4 generate~ (process 5): generate an object layout for an idea without a reference arrangement. */
export async function model4GenerateLayout(idea: Idea): Promise<PlacedObject[]> {
  const prompt =
    `Design idea: ${idea.description}\nObjects: ${idea.objects.join(', ')}\n\n` +
    'Compose these objects on a square canvas. Give each object a bounding box (normalized 0..1, origin top-left) so that the ' +
    'composition communicates the idea: consider size hierarchy, foreground/background, and balance. Boxes may overlap.';
  return callModel(
    {
      role: 'model_4',
      prompt,
      schema: {
        type: 'object',
        properties: {
          layout: {
            type: 'array',
            items: { type: 'object', properties: { object: { type: 'string' }, box: BOX_SCHEMA }, required: ['object', 'box'] },
          },
        },
        required: ['layout'],
      },
    },
    (raw) => {
      const placed: PlacedObject[] = [];
      for (const l of raw.layout ?? []) {
        const obj = String(l.object ?? '').trim().toLowerCase();
        if (!idea.objects.includes(obj) || placed.some((p) => p.label === obj) || !l.box) continue;
        const b = clampBox(l.box);
        if (b.w < 0.02 || b.h < 0.02) continue;
        placed.push({ label: obj, ...b });
      }
      if (placed.length < Math.min(2, idea.objects.length)) throw new Error('model_4 layout: too few valid boxes');
      return placed;
    },
  );
}

/** model_5 generate~: render a layout-conditioned image (SVG) from placed objects and the description. */
export async function model5Render(description: string, placed: PlacedObject[], aspect: number): Promise<string> {
  const { width, height } = canvasSize(aspect);
  const prompt =
    `Render this design idea as an SVG image of ${width}×${height} pixels (viewBox="0 0 ${width} ${height}").\n` +
    `Idea: ${description}\nPlace each object inside its box (pixels):\n` +
    placed
      .map(
        (p) =>
          `- ${p.label}: x=${Math.round(p.x * width)} y=${Math.round(p.y * height)} w=${Math.round(p.w * width)} h=${Math.round(p.h * height)}`,
      )
      .join('\n') +
    '\nFill the remaining canvas with a fitting background. Keep it under 6000 characters.';
  return callModel(
    { role: 'model_5', prompt, schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] } },
    (raw) => validateSvg(raw.svg, width, height),
  );
}

/** model_6 translate: convert a generated image into a low-fidelity sketch. */
export async function model6Sketch(imageSvg: string, aspect: number): Promise<string> {
  const { width, height } = canvasSize(aspect);
  const prompt =
    `Convert this SVG (${width}×${height}) into a low-fidelity pencil sketch SVG with the same viewBox, keeping every object's position ` +
    `and outline structure. Keep it under 6000 characters.\n\n${imageSvg}`;
  return callModel(
    { role: 'model_6', prompt, schema: { type: 'object', properties: { svg: { type: 'string' } }, required: ['svg'] } },
    (raw) => validateSvg(raw.svg, width, height),
  );
}

async function renderDrafts(
  track: StepTracker,
  items: { description: string; placed: PlacedObject[]; layoutIndex?: number }[],
  aspect: number,
): Promise<Draft[]> {
  const images = await track('model_5 generate', () => Promise.all(items.map((it) => model5Render(it.description, it.placed, aspect))));
  const sketches = await track('model_6 translate', () => Promise.all(images.map((svg) => model6Sketch(svg, aspect))));
  return items.map((it, i) => ({ placed: it.placed, imageSvg: images[i], sketchSvg: sketches[i], layoutIndex: it.layoutIndex }));
}

/** Process 4: recombination with a reference arrangement. */
export async function runProcess4(mergeKeywords: string[], arrangement: Arrangement, track: StepTracker): Promise<MergeResult> {
  const ideas = await track('model_4 generate', () => model4GenerateIdeas(mergeKeywords, arrangement.boxes.length));
  const variants = await track('tool_3 expand', async () => tool3Expand(arrangement));
  if (variants.length < 3) throw new Error('tool_3: could not vary the arrangement');
  const placed = await track('model_4 match', () => Promise.all(ideas.map((idea, i) => model4Match(idea, variants[i].boxes))));
  const drafts = await renderDrafts(
    track,
    ideas.map((idea, i) => ({ description: idea.description, placed: placed[i], layoutIndex: variants[i].index })),
    arrangement.aspect,
  );
  return {
    id: randomUUID(),
    mode: 'with-arrangement',
    mergeKeywords,
    aspect: arrangement.aspect,
    arrangement,
    layoutVariants: variants,
    usedLayoutIndices: variants.slice(0, 3).map((v) => v.index),
    ideas: ideas.map((idea, i): IdeaResult => ({ ...idea, draft: drafts[i], moreSketches: [] })),
    createdAt: Date.now(),
  };
}

/** Process 5: recombination without a reference arrangement. */
export async function runProcess5(mergeKeywords: string[], track: StepTracker): Promise<MergeResult> {
  const ideas = await track('model_4 generate', () => model4GenerateIdeas(mergeKeywords));
  const layouts = await track('model_4 generate layouts', () => Promise.all(ideas.map((idea) => model4GenerateLayout(idea))));
  const drafts = await renderDrafts(
    track,
    ideas.map((idea, i) => ({ description: idea.description, placed: layouts[i] })),
    1,
  );
  return {
    id: randomUUID(),
    mode: 'without-arrangement',
    mergeKeywords,
    aspect: 1,
    usedLayoutIndices: [],
    ideas: ideas.map((idea, i): IdeaResult => ({ ...idea, draft: drafts[i], moreSketches: [] })),
    createdAt: Date.now(),
  };
}

/** Process 6: five more sketches for a chosen idea using alternative arrangements. */
export async function runProcess6(
  chosen: Idea,
  layoutVariants: Layout[],
  used: number[],
  aspect: number,
  track: StepTracker,
): Promise<MoreSketchesResult> {
  const alternates = await track('tool_3 select', async () => tool3Select(layoutVariants, used, 5));
  if (!alternates.length) throw new Error('No unused alternative arrangements left for this concept.');
  const placed = await track('model_4 match', () => Promise.all(alternates.map((l) => model4Match(chosen, l.boxes))));
  const drafts = await renderDrafts(
    track,
    alternates.map((l, i) => ({ description: chosen.description, placed: placed[i], layoutIndex: l.index })),
    aspect,
  );
  return { drafts, usedLayoutIndices: [...used, ...alternates.map((l) => l.index)] };
}
