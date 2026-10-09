import { z } from "zod";
import { callModel, callModelJson } from "./model.ts";
import {
  DEPTH_COLS,
  DEPTH_ROWS,
  DepthMapSchema,
  NewDirectionsSchema,
  SEGMENT_CATEGORIES,
  SegmentationMapSchema,
  type Controls,
  type DepthMap,
  type SegmentationMap,
} from "../shared/types.ts";

/** [model_1 extract]: room_image → segmentation_map */
export async function extractSegmentation(imagePath: string): Promise<SegmentationMap> {
  const prompt = `You are a semantic segmentation model for interior photos.
Segment the room photo into labelled regions. Cover the architecture (walls, floor, ceiling), openings (windows, doors), fixtures (radiators, lights, built-ins), furniture and major decor.
Return 6 to 25 regions. For each region give:
- "label": short name, e.g. "back wall", "floor", "window", "sofa"
- "category": one of ${SEGMENT_CATEGORIES.map((c) => `"${c}"`).join(", ")}
- "polygon": 3 to 24 [x, y] points tracing the region outline, normalized to 0..1 (x from left, y from top).
List large background regions (walls, floor, ceiling) first and objects after them, so later regions draw on top.
Respond with ONLY JSON: {"regions": [{"label": "...", "category": "...", "polygon": [[x,y], ...]}, ...]}`;
  return callModelJson({ role: "model_1", prompt, imagePaths: [imagePath] }, SegmentationMapSchema);
}

/** [model_2 extract]: room_image (+ segmentation_map in state) → depth_map */
export async function extractDepth(imagePath: string): Promise<DepthMap> {
  const prompt = `You are a monocular depth estimation model for interior photos.
Estimate relative depth for the room photo on a grid of ${DEPTH_ROWS} rows by ${DEPTH_COLS} columns covering the whole image (row 0 = top, column 0 = left).
Each cell is a number from 0 (nearest to the camera) to 1 (farthest), with two decimals. Use the room's perspective: the floor near the bottom of the photo is near; the back wall is far; objects are nearer than the wall behind them.
Also give "vanishingPoint": the [x, y] of the main perspective vanishing point, normalized 0..1.
Respond with ONLY JSON: {"rows": ${DEPTH_ROWS}, "cols": ${DEPTH_COLS}, "grid": [[...${DEPTH_COLS} numbers], ... ${DEPTH_ROWS} rows], "vanishingPoint": [x, y]}`;
  return callModelJson({ role: "model_2", prompt, imagePaths: [imagePath] }, DepthMapSchema);
}

/** Text summary of the spatial representations, for prompts of later models. */
export function describeRoom(seg: SegmentationMap, depth: DepthMap): string {
  return seg.regions
    .map((r) => {
      const xs = r.polygon.map((p) => p[0]);
      const ys = r.polygon.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const d = depthAt(depth, cx, cy);
      return `- ${r.label} (${r.category}), bbox x ${f(Math.min(...xs))}-${f(Math.max(...xs))}, y ${f(Math.min(...ys))}-${f(Math.max(...ys))}, depth ${f(d)}`;
    })
    .join("\n");
}

function depthAt(depth: DepthMap, x: number, y: number): number {
  const r = Math.min(depth.rows - 1, Math.max(0, Math.floor(y * depth.rows)));
  const c = Math.min(depth.cols - 1, Math.max(0, Math.floor(x * depth.cols)));
  return depth.grid[r][c];
}
const f = (n: number) => n.toFixed(2);

export interface ExpandInput {
  requirements: string;
  controls: Controls;
  preferredPrompts: string[];
  segmentation: SegmentationMap;
  depth: DepthMap;
  /** Present only in the first round (process 2); the refinement loop (process 3) works without it. */
  roomImagePath?: string;
  previousDirections?: string[];
}

/** [model_3 expand]~: requirements + controls + preferred_prompts (+ room) → new_directions */
export async function expandDirections(input: ExpandInput): Promise<string[]> {
  const { controls } = input;
  const n = controls.numDesigns;
  const novelty =
    input.preferredPrompts.length === 0
      ? ""
      : controls.novelty < 0.34
        ? "Stay close to the preferred prompts: produce variations on what the user liked."
        : controls.novelty < 0.67
          ? "Mix: about half the directions refine what the user liked, the others explore new ideas compatible with it."
          : "Explore: use the preferred prompts only as a hint of taste, and propose clearly different ideas.";
  const prompt = `You are an interior design assistant. Propose ${n} distinct design directions for redesigning the user's room.
${input.roomImagePath ? "Look at the room photo." : "You do not see the photo; use the room layout below."}

Room layout (from segmentation and depth; coordinates 0..1, depth 0 near, 1 far):
${describeRoom(input.segmentation, input.depth)}

User requirements:
${input.requirements.trim() || "(none given)"}

Controls:
- room type: ${controls.roomType}
- style: ${controls.style}
- palette: ${controls.palette || "open"}
- mood: ${controls.mood || "open"}
- budget: ${controls.budget}

Preferred prompts (designs the user liked or bookmarked):
${input.preferredPrompts.length ? input.preferredPrompts.map((p) => `- ${p}`).join("\n") : "(none yet)"}
${novelty}
${input.previousDirections?.length ? `Avoid repeating these earlier directions:\n${input.previousDirections.map((d) => `- ${d}`).join("\n")}` : ""}

Each direction is 1-3 sentences, concrete and visual: name key furniture pieces, materials, colours, lighting and where they go in this room. Every direction must satisfy the requirements and controls.
Respond with ONLY JSON: {"directions": ["...", ...]} with exactly ${n} items.`;
  const out = await callModelJson(
    { role: "model_3", prompt, imagePaths: input.roomImagePath ? [input.roomImagePath] : undefined },
    NewDirectionsSchema,
  );
  return out.directions.slice(0, n);
}

export interface GenerateInput {
  imagePrompt: string;
  segmentation: SegmentationMap;
  depth: DepthMap;
  controls: Controls;
  aspect: number; // width / height of the room photo
}

const SvgSchema = z.string().min(50);

/**
 * [model_4 generate]~: image_prompt conditioned on segmentation_map + depth_map → design image.
 * No image model is available locally, so the model draws an SVG illustration that keeps the
 * room structure (the segmentation polygons) and perspective (depth). Swap this function to use
 * a real conditioned image generator.
 */
export async function generateDesignImage(input: GenerateInput): Promise<string> {
  const W = 800;
  const H = Math.round(W / input.aspect);
  const structural = input.segmentation.regions.map((r) => ({
    label: r.label,
    category: r.category,
    points: r.polygon.map(([x, y]) => [Math.round(x * W), Math.round(y * H)]),
  }));
  const vp = input.depth.vanishingPoint;
  const fidelity = input.controls.structureFidelity;
  const prompt = `You are an image generator for interior redesign, conditioned on a segmentation map and a depth map of the user's room. You output SVG.

Image prompt:
${input.imagePrompt}

Canvas: width ${W}, height ${H}. Use viewBox="0 0 ${W} ${H}".

Segmentation map of the room (polygons in canvas pixels, background first):
${JSON.stringify(structural)}

Depth: perspective vanishing point at (${Math.round(vp[0] * W)}, ${Math.round(vp[1] * H)}). Per-region depth (0 near, 1 far):
${describeRoom(input.segmentation, input.depth)}

Structure fidelity ${fidelity.toFixed(2)} (1 = keep every structure/opening polygon exactly; 0 = loose).
Rules:
- Draw walls, floor, ceiling, windows and doors on their segmentation polygons.
- Replace furniture and decor according to the image prompt; place new furniture on the floor in plausible places, sized by perspective (farther = smaller, converging towards the vanishing point).
- Use the palette and materials from the prompt; use linearGradient fills for light and shading, subtle shadows under furniture, and texture hints (wood grain lines, rug patterns, plants).
- Make it a polished, coherent architectural illustration. No text, no labels, no scripts, no external images, no foreignObject.
- Keep the SVG under 14000 characters.
Respond with ONLY the SVG markup, starting with <svg and ending with </svg>.`;
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({
      role: "model_4",
      prompt: attempt ? `${prompt}\n\nPrevious output was invalid (${lastErr}). Output only <svg>…</svg>.` : prompt,
      timeoutMs: 400_000,
    });
    const m = text.match(/<svg[\s\S]*<\/svg>/i);
    if (m && SvgSchema.safeParse(m[0]).success) return sanitizeSvg(m[0], W, H);
    lastErr = "no complete <svg> element";
  }
  throw new Error(`model_4: ${lastErr}`);
}

/** Remove anything executable or external from generated SVG. */
export function sanitizeSvg(svg: string, W: number, H: number): string {
  let s = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(s)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(s)) s = s.replace(/<svg/i, `<svg viewBox="0 0 ${W} ${H}"`);
  return s;
}
