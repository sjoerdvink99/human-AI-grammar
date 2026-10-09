// One prompt per model operation in the design. Each builds its prompt only from the
// representations present in the state that precedes the operation.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ModelRequest, RegionSpec, Visual } from '../shared/types.ts';
import { extractSvg } from '../shared/svg.ts';
import { callModel } from './provider.ts';

const SYSTEM = `You are an illustrator who draws by writing SVG code.
Output rules (strict):
- Reply with exactly one complete SVG document and nothing else: no prose, no markdown fences.
- Root element: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">. Draw in that 512x512 coordinate space; (0,0) is top-left.
- Fill the whole canvas (include a background). Use shapes, paths, gradients, and filters for a rich, finished illustration.
- No <script>, no event handlers, no <foreignObject>, no external links or fonts, no embedded raster images unless you are told to keep one.
- Keep the file under about 25 KB.`;

/** Each candidate in a collection gets a different variation hint so the collection is diverse. */
const VARIATION = [
  'Interpret the request faithfully with a balanced composition.',
  'Take a bolder interpretation: different viewpoint, palette, or composition from the obvious one.',
  'Take a minimal, stylized interpretation with a restrained palette.',
  'Take a detailed, atmospheric interpretation with rich lighting.',
];

interface Ctx {
  dir: string;
  files: string[];
}

/** Describe a visual for the model: SVG as source text, raster as a file it must Read. */
async function describeVisual(v: Visual, name: string, ctx: Ctx): Promise<string> {
  if (v.kind === 'svg') {
    return `${name} (SVG source):\n${v.svg}\n`;
  }
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.*)$/i.exec(v.dataUrl);
  if (!m) throw new Error(`${name}: unsupported image format`);
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
  const file = path.join(ctx.dir, `${name.replace(/\W+/g, '_')}_${ctx.files.length}.${ext}`);
  await writeFile(file, Buffer.from(m[2], 'base64'));
  ctx.files.push(file);
  return `${name}: a raster image at ${file}. Use the Read tool to look at it before drawing.\n`;
}

function describeRegions(regions: RegionSpec[]): string {
  return regions
    .map(
      (r) =>
        `Region ${r.index + 1}: x=${r.box.x}, y=${r.box.y}, width=${r.box.w}, height=${r.box.h} (${r.location}).` +
        (r.instruction ? ` Instruction: ${r.instruction}` : ''),
    )
    .join('\n');
}

async function buildPrompt(req: ModelRequest, variant: number, ctx: Ctx): Promise<string> {
  const vary = VARIATION[variant % VARIATION.length];
  switch (req.op) {
    case 'generateFromPrompt': // P1 [model generate]~  r1 -> r2*
      return `Draw an illustration for this prompt:\n"${req.prompt}"\n\n${vary}`;

    case 'generateFromSketch': // P2 [model generate]~  r4 + r5 -> r6*
      return (
        `Draw a finished illustration from the user's sketch/reference and prompt.\n` +
        `Prompt: "${req.prompt}"\n\n` +
        (await describeVisual(req.reference, 'Sketch', ctx)) +
        `\nFollow the sketch's composition: keep the placement, sizes and outlines of its shapes, and turn them into a polished picture that matches the prompt.\n${vary}`
      );

    case 'modifyWithReference': // P3 [model modify]~  r3 + r1 + r5 -> r6*
      return (
        `Modify the current image using a reference image the user provided.\n` +
        `Original prompt of the current image: "${req.prompt}"\n\n` +
        (await describeVisual(req.working, 'Current image', ctx)) +
        '\n' +
        (await describeVisual(req.reference, 'Reference image', ctx)) +
        `\nKeep the subject and composition of the current image, and bring in what the reference shows (its style, colors, shapes, or added content). Return the modified current image.\n${vary}`
      );

    case 'modifyRegions': // P4 [model modify]~  r3 + r1 + r8* + r10* -> r11*
      return (
        `Edit specific regions of the current image. Each region has its own instruction.\n` +
        `Original prompt of the current image: "${req.prompt}"\n\n` +
        (await describeVisual(req.working, 'Current image', ctx)) +
        `\nRegions (in the 512x512 coordinate space):\n${describeRegions(req.regions)}\n\n` +
        `Apply each instruction inside its region. Leave everything outside the regions as it is: start from the current SVG source and change only the elements that fall in the regions.\n${vary}`
      );

    case 'modifyFromNode': // P6 [model modify]~  r1_2 + r3_1 -> r14*
      return (
        `Revise this image so it matches the edited prompt.\n` +
        `Edited prompt: "${req.prompt}"\n\n` +
        (await describeVisual(req.image, 'Image', ctx)) +
        `\nStart from the image; change what the edited prompt requires and keep the rest recognizable.\n${vary}`
      );

    case 'generateBranch': // P7 [model generate]~  r12 + r16 -> r17*
      return (
        `Draw a new illustration for this instruction:\n"${req.instruction}"\n\n` +
        (req.lineage.length
          ? `It continues an exploration whose earlier prompts were, from oldest to newest:\n${req.lineage
              .map((p, i) => `${i + 1}. ${p}`)
              .join('\n')}\nUse that as context; the new instruction takes priority.\n\n`
          : '') +
        vary
      );

    case 'blendRegion': // P8 [model modify]~  r19 + r20 + r21 -> r22*
      return (
        `The user pasted one picture onto another to make a rough composite. Rework it into one coherent image.\n\n` +
        (await describeVisual(req.composite, 'Composite', ctx)) +
        `\nFocus region: ${describeRegions([req.region])}\n` +
        `Change the focus region so it follows the instruction and blends naturally with its surroundings (matching style, light and colors). ` +
        `Outside the region keep the composite as it is. You may flatten the nested <svg> elements into one drawing.\n${vary}`
      );

    case 'composeScene': {
      // P9/P10 [model compose]~  r24* + r25 + r26 + r27 -> r28
      let elems = '';
      for (let i = 0; i < req.elements.length; i++) {
        elems += await describeVisual(req.elements[i], `Element ${i + 1}`, ctx);
        elems += '\n';
      }
      return (
        `Compose one scene from several element images, following the user's layout.\n` +
        `Scene description: "${req.description}"\n\n${elems}` +
        `Layout (where each element goes, in the 512x512 coordinate space):\n${describeRegions(req.layout)}\n\n` +
        `Redraw each element's subject at its layout box (same order of overlap: later elements in front), in one consistent style that fits the scene description, with a background that unifies the scene.`
      );
    }
  }
}

export async function runOperation(req: ModelRequest, variant: number): Promise<Visual> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  const ctx: Ctx = { dir, files: [] };
  try {
    const prompt = await buildPrompt(req, variant, ctx);
    let lastErr: unknown;
    // validate generative output; one retry on invalid SVG
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await callModel({
        system: SYSTEM,
        prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous reply was not a valid SVG document. Reply with only the SVG.`,
        imageFiles: ctx.files,
        imageDir: dir,
      });
      try {
        return { id: randomUUID(), kind: 'svg', svg: extractSvg(text) };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
