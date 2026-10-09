import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { callModel, extractJson } from "./model.ts";
import {
  countShapes,
  Params,
  sanitizeSvg,
  SHAPES,
  TrainRequest,
  TranslateRequest,
  validateParams,
} from "../shared/types.ts";

const PRIMITIVE_DOC = `Each primitive is a numeric vector of exactly 10 numbers:
[shape, cx, cy, rx, ry, angle, r, g, b, a]
- shape: ${SHAPES.map((s, i) => `${i}=${s}`).join(", ")}
- cx, cy: centre in image pixels (origin top-left)
- rx, ry: half-width and half-height in pixels
- angle: rotation in degrees, clockwise, about the centre
- r, g, b: colour 0-255
- a: opacity 0.05-1
Primitives are painted in order over the background, later ones on top.`;

const OUTPUT_DOC = `Reply with ONLY a JSON object, no prose:
{"background":[r,g,b],"primitives":[[shape,cx,cy,rx,ry,angle,r,g,b,a], ...]}`;

function regionText(r: { x: number; y: number; w: number; h: number }) {
  return `x=${Math.round(r.x)}..${Math.round(r.x + r.w)}, y=${Math.round(r.y)}..${Math.round(r.y + r.h)}`;
}

/** Builds the train prompt from the representations in the preceding state only. */
export function trainPrompt(req: TrainRequest, file: string): string {
  const { width, height, region } = req;
  const head = `You are fitting a compact numeric representation of an image: a background colour plus a list of geometric primitives that, when painted, approximate the image.
The image file is ${file} (${width}x${height} pixels). Read it with the Read tool and look at it carefully.
${PRIMITIVE_DOC}`;
  const focus = `Selected region (where detail matters most): ${regionText(region)}.`;

  if (req.mode === "initial") {
    return `${head}
${focus}
Use about 40 primitives in total: spend roughly 75% of them inside the selected region to capture its shapes, colours and edges faithfully, and use a few large primitives to cover the rest of the image coarsely. Start with large shapes, then smaller details.
${OUTPUT_DOC}`;
  }
  const current = JSON.stringify({ background: req.params!.background, primitives: req.params!.primitives });
  if (req.mode === "refit") {
    return `${head}
The image is the current rendering of the parameters below with new paint strokes composited on top (stroke opacity ${req.blend!.opacity.toFixed(2)}, stroke scale ${req.blend!.scale.toFixed(2)}).
${focus}
Current parameters:
${current}
Update the parameters so they reproduce the image including the new strokes. Keep primitives that still match unchanged, adjust or add primitives where the strokes changed the image. Weight the strokes according to their opacity. Keep the total under 160 primitives.
${OUTPUT_DOC}`;
  }
  return `${head}
The image is the current rendering of the parameters below.
New selected region: ${regionText(region)}.
Current parameters:
${current}
Refocus the representation on the new region with a budget of exactly ${req.budget} primitives in total: re-approximate the area inside the new region with finer primitives (more of the budget) and summarise everything outside it with fewer, larger primitives, preserving its colours and layout.
${OUTPUT_DOC}`;
}

/** [model train]: image + region (+ current params + blend/budget) -> params (r3). */
export async function train(req: TrainRequest): Promise<Params> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    const b64 = req.image.replace(/^data:image\/\w+;base64,/, "");
    const file = path.join(dir, "image.png");
    await writeFile(file, Buffer.from(b64, "base64"));
    const prompt = trainPrompt(req, file);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await callModel({ role: `train:${req.mode}`, prompt, cwd: dir, allowRead: true });
        return validateParams(extractJson(text), req.width, req.height);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function translatePrompt(req: TranslateRequest): string {
  const { params, region } = req;
  return `Translate this numeric image representation into an SVG image.
Canvas: width=${params.width}, height=${params.height}. Selected region: ${regionText(region)}.
Background colour: rgb(${params.background.join(",")}).
${PRIMITIVE_DOC}
Primitives (${params.primitives.length}):
${JSON.stringify(params.primitives)}

Rules:
- Output a single <svg xmlns="http://www.w3.org/2000/svg" width="${params.width}" height="${params.height}" viewBox="0 0 ${params.width} ${params.height}"> element.
- First a <rect> filling the canvas with the background colour.
- Then exactly one element per primitive, in order: ellipse -> <ellipse>, rect -> <rect> centred on (cx,cy) with size 2rx x 2ry, triangle -> <polygon> isoceles pointing up with apex (cx, cy-ry) and base corners (cx-rx, cy+ry), (cx+rx, cy+ry). Apply rotate(angle cx cy) via transform, fill rgb(r,g,b), fill-opacity a.
- No scripts, no external references, no text, no comments.
Reply with ONLY the SVG markup.`;
}

/** [model translate]: params (r3) + region -> render (r4) SVG. */
export async function translate(req: TranslateRequest): Promise<{ svg: string; warning?: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await callModel({ role: "translate", prompt: translatePrompt(req), cwd: dir });
        const svg = sanitizeSvg(text);
        const n = countShapes(svg) - 1;
        const expected = req.params.primitives.length;
        const warning =
          Math.abs(n - expected) > Math.max(2, expected * 0.1)
            ? `render has ${n} shapes for ${expected} primitives`
            : undefined;
        return { svg, warning };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
