/**
 * Model steps of the design ([model generate]~ in processes 7 and 9, [model modify]~ in process 8).
 *
 * The design's model is a diffusion model with ControlNet. No image-model API is available
 * in this build, so every model step goes through ONE provider function, `callModel()`,
 * which shells out to the local Claude Code CLI. Claude "paints" by returning an SVG; the
 * browser rasterises it. Swap `callModel()` (or the three op functions) to use a real
 * diffusion backend.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const IMAGE_SIZE = 512;

export interface ModelFile {
  name: string; // e.g. "image_input.png"
  dataUrl: string; // PNG data URL
}

export interface ModelCall {
  prompt: string;
  files?: ModelFile[];
  timeoutMs?: number;
}

/** The single swappable provider function. Returns the model's text output. */
export async function callModel({ prompt, files = [], timeoutMs = 300_000 }: ModelCall): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    const paths: string[] = [];
    for (const f of files) {
      const p = path.join(dir, path.basename(f.name));
      const b64 = f.dataUrl.replace(/^data:image\/\w+;base64,/, '');
      await writeFile(p, Buffer.from(b64, 'base64'));
      paths.push(p);
    }
    const fullPrompt =
      files.length > 0
        ? `${prompt}\n\nInput image files (read each with the Read tool before answering):\n${files
            .map((f, i) => `- ${f.name}: ${paths[i]}`)
            .join('\n')}`
        : prompt;

    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', fullPrompt, '--output-format', 'json', '--allowedTools', 'Read'];
    if (process.env.SYSTEMX_MODEL) args.push('--model', process.env.SYSTEMX_MODEL);

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error('Model call timed out'));
      }, timeoutMs);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
        else resolve(out);
      });
    });

    const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
    if (parsed.is_error || typeof parsed.result !== 'string') {
      throw new Error(`Model returned an error: ${String(parsed.result).slice(0, 300)}`);
    }
    return parsed.result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Validate and sanitise model output: it must be one standalone 512×512 SVG with no scripts or external refs. */
export function extractSvg(text: string): string {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Model output contained no <svg> image');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  // Force the canonical size so the result aligns with the canvas.
  svg = svg.replace(/<svg\b([^>]*)>/i, (_all, attrs: string) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    if (!/viewBox/i.test(a)) a += ` viewBox="0 0 ${IMAGE_SIZE} ${IMAGE_SIZE}"`;
    if (!/xmlns=/i.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${a} width="${IMAGE_SIZE}" height="${IMAGE_SIZE}">`;
  });
  if (svg.length < 80) throw new Error('Model produced an empty image');
  return svg;
}

const PAINTER_ROLE = `You are acting as the image generator of a visual design tool, standing in for a diffusion model with ControlNet.
You cannot output pixels, so you paint by writing ONE self-contained SVG image of exactly 512x512 (viewBox="0 0 512 512").
Make it a finished, rich image (not a diagram): fill the whole frame, use gradients, layered shapes, shading, highlights and filters (feGaussianBlur, feTurbulence) to suggest materials and textures.
Do not use <image>, <script>, <foreignObject>, external links or text labels unless text is explicitly requested.
Answer with only the SVG markup, nothing else.`;

export interface GlobalInputs {
  image_input: string;
  color_control: string;
  edge_control: string;
  softedge_control: string;
}

/** Process 7 — [model generate]~ : image-first generation from the full canvas and three control images. */
export async function generateGlobal(inp: GlobalInputs): Promise<string> {
  const prompt = `${PAINTER_ROLE}

Mode: IMAGE-FIRST, GLOBAL. The designer composed a visual prompt on a canvas (image_input.png) by collaging cut-out objects, color strokes, texture strokes and pen lines.
Generate a coherent, polished image that FOLLOWS THE COMPOSITION closely:
- keep every object at the same position, size and silhouette as in image_input.png and edge_control.png;
- keep the colour layout of color_control.png (same colours in the same areas);
- render textured strokes as surfaces with that texture, following softedge_control.png for soft contours;
- turn rough strokes into plausible, refined forms; blend everything into one scene with consistent lighting.
Infer the subject from the composition itself.`;
  const text = await callModel({
    prompt,
    files: [
      { name: 'image_input.png', dataUrl: inp.image_input },
      { name: 'color_control.png', dataUrl: inp.color_control },
      { name: 'edge_control.png', dataUrl: inp.edge_control },
      { name: 'softedge_control.png', dataUrl: inp.softedge_control },
    ],
  });
  return extractSvg(text);
}

export interface LocalInputs {
  canvas: string;
  mask: string;
}

/** Process 8 — [model modify]~ : regenerate only inside the mask, preserve the rest. */
export async function modifyLocal(inp: LocalInputs): Promise<string> {
  const prompt = `${PAINTER_ROLE}

Mode: IMAGE-FIRST, LOCAL (inpainting). canvas.png is the current image. mask.png is white where new content must be generated and black where the image must be preserved.
Repaint the WHOLE 512x512 frame so that the black-mask areas reproduce canvas.png as faithfully as possible (same shapes and colours in the same places),
while the white-mask areas are regenerated: refine and complete whatever rough strokes, objects, colours and textures the designer placed there into polished content that blends seamlessly with its surroundings.
The white areas must never come out empty or plain background: fill them with meaningful, detailed content that continues the scene.
(Outside the mask your output will be replaced by the original pixels, so concentrate detail inside the white areas, but keep edges continuous.)
`;
  const text = await callModel({
    prompt,
    files: [
      { name: 'canvas.png', dataUrl: inp.canvas },
      { name: 'mask.png', dataUrl: inp.mask },
    ],
  });
  return extractSvg(text);
}

export interface TextFirstInputs {
  text_prompt: string;
  color_control: string;
  edge_control: string;
}

/** Process 9 — [model generate]~ : text-first generation guided by two control images. */
export async function generateTextFirst(inp: TextFirstInputs): Promise<string> {
  const prompt = `${PAINTER_ROLE}

Mode: TEXT-FIRST. Generate an image PRIMARILY from this text prompt: "${inp.text_prompt.trim()}".
Use the designer's visual composition only as soft guidance for appearance:
- color_control.png: the rough colour layout and palette to borrow;
- edge_control.png: rough shapes and placement to loosely respect.
The text decides WHAT is depicted; the controls influence HOW it looks (colours, placement, shapes). You may depart from the controls where the text requires it.`;
  const text = await callModel({
    prompt,
    files: [
      { name: 'color_control.png', dataUrl: inp.color_control },
      { name: 'edge_control.png', dataUrl: inp.edge_control },
    ],
  });
  return extractSvg(text);
}
