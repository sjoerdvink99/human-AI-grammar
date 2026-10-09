// Model steps of the design. One prompt per operation, built only from the representations in the preceding state.
//   model_1 generate~ : image_1 + brush_strokes* + edit_settings          -> prompt_1
//   model_2 extract   : image_1                                           -> edges_1
//   model_3 modify~   : image_1 + edit_settings + prompt + edge_condition + color_condition + mask -> image_2 / refined_image_1
//                       image_1 + subtract_settings + subtract_* conditions                       -> subtracted_image_1

import type {
  ExtractEdgesRequest,
  ExtractEdgesResponse,
  GuessPromptRequest,
  GuessPromptResponse,
  ModifyRequest,
  ModifyResponse,
} from "../shared/types.js";
import { callModel as defaultCallModel, type ModelCall } from "./model.js";

export type CallModel = (call: ModelCall) => Promise<string>;

// ---------- output parsing & validation ----------

/** Pull the first JSON object out of a model reply (tolerates code fences and surrounding prose). */
export function extractJson(text: string): Record<string, unknown> {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("model reply contained no JSON object");
  const obj = JSON.parse(candidate.slice(start, end + 1));
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) throw new Error("model reply is not a JSON object");
  return obj as Record<string, unknown>;
}

const MAX_SVG = 400_000;

/** Validate and sanitize an SVG produced by a model so it can be rasterized safely in the browser. */
export function sanitizeSvg(raw: unknown, width: number, height: number): string {
  if (typeof raw !== "string") throw new Error("svg field missing");
  let svg = raw.trim();
  const s = svg.indexOf("<svg");
  const e = svg.lastIndexOf("</svg>");
  if (s < 0 || e < 0) throw new Error("svg field is not an <svg> document");
  svg = svg.slice(s, e + "</svg>".length);
  if (svg.length > MAX_SVG) throw new Error("svg too large");
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<image\b[\s\S]*?(?:\/>|<\/image>)/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  // Force the coordinate system to the image size so the browser can composite pixel-aligned.
  svg = svg.replace(/^<svg\b[^>]*>/, (tag) => {
    let t = tag
      .replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/g, "")
      .replace(/^<svg/, `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"`);
    if (!/xmlns=/.test(t)) t = t.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    return t;
  });
  return svg;
}

export function validatePrompt(raw: unknown): string {
  if (typeof raw !== "string") throw new Error("prompt field missing");
  const p = raw.replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
  if (!p) throw new Error("model returned an empty prompt");
  return p.length > 200 ? p.slice(0, 200).trim() : p;
}

// ---------- model_1 generate~ : guess the prompt ----------

export async function guessPrompt(req: GuessPromptRequest, callModel: CallModel = defaultCallModel): Promise<GuessPromptResponse> {
  const edgeCount = req.strokes.filter((s) => s.kind === "edge").length;
  const colors = [...new Set(req.strokes.filter((s) => s.kind === "color").map((s) => s.color))];
  const prompt = `You are model_1 in an image editor. A user has drawn brush strokes on top of a picture to ADD or CHANGE something.
Guess what the user intends to draw and write a short image-generation prompt for it.

Files:
- image.png: the current picture (image_1).
- strokes.png: the same picture with the user's strokes drawn on top. White/light outline strokes are sketch lines (shape of the new content); solid coloured strokes indicate the colour the content should have.

Stroke summary: ${edgeCount} sketch stroke(s); colour stroke(s) with colours: ${colors.length ? colors.join(", ") : "none"}.
Edit strength setting: ${req.settings.strength}.

Rules: describe only the content inside the stroked area, in 3-12 words, as a noun phrase (e.g. "a red hot air balloon"). Mention the colour if colour strokes were used. Do not describe the rest of the picture.
Reply with only JSON: {"prompt": "<your prompt>"}`;
  const text = await callModel({
    role: "model_1",
    prompt,
    images: [
      { name: "image.png", dataUrl: req.image },
      { name: "strokes.png", dataUrl: req.strokesOverlay },
    ],
  });
  return { prompt: validatePrompt(extractJson(text).prompt) };
}

// ---------- model_2 extract : edge map of image_1 ----------

export async function extractEdges(req: ExtractEdgesRequest, callModel: CallModel = defaultCallModel): Promise<ExtractEdgesResponse> {
  const prompt = `You are model_2, an edge detector. Look at image.png (${req.width}x${req.height} pixels).
Trace the prominent edges and contours of the picture: object outlines, horizon lines, major internal boundaries. Do not trace texture noise.
Output them as an SVG line drawing with viewBox="0 0 ${req.width} ${req.height}" using image pixel coordinates:
- first a <rect width="100%" height="100%" fill="black"/>
- then <path> or <polyline> elements with fill="none" stroke="white" stroke-width="2", coordinates as accurate as you can.
Use at most 60 path elements. Reply with only JSON: {"svg": "<svg ...>...</svg>"}`;
  const text = await callModel({ role: "model_2", prompt, images: [{ name: "image.png", dataUrl: req.image }] });
  return { svg: sanitizeSvg(extractJson(text).svg, req.width, req.height) };
}

// ---------- model_3 modify~ : edit the masked region ----------

export async function modifyImage(req: ModifyRequest, callModel: CallModel = defaultCallModel): Promise<ModifyResponse> {
  const { width: w, height: h } = req;
  const common = `Files (all ${w}x${h} pixels, same coordinates):
- image.png: the current picture (image_1).
- mask.png: white = region you must repaint, black = keep the original.
- edges.png: edge condition — white lines on black. Inside the white mask region these lines are the shapes the result must follow.
- colors.png: colour condition — the picture with colour hints; inside the mask, use these colours.

Output an SVG painting with viewBox="0 0 ${w} ${h}" in image pixel coordinates. It will be layered ONLY where mask.png is white, on top of ${
    req.mode === "add"
      ? "image.png — transparent parts of your SVG keep the original pixels, so do NOT add a background rectangle; paint only what changes"
      : "colors.png — transparent parts show that blurred fill, so paint over the whole mask region with background that continues image.png's surroundings seamlessly"
  }.
- Draw with filled shapes, gradients and simple shading so the result looks like part of the picture's style.
- Content outside the mask is ignored. Do not use <image>, <text>, scripts or external references.
Reply with only JSON: {"svg": "<svg ...>...</svg>", "summary": "<one sentence describing what you painted>"}`;

  let task: string;
  if (req.mode === "add") {
    const s = req.editSettings;
    const prompt = (req.prompt ?? "").trim();
    if (!prompt) throw new Error("add mode needs a prompt");
    task = `You are model_3, an image editing model. ADD or CHANGE content in the masked region.
Prompt: "${prompt}"
Edit strength: ${s?.strength ?? "balanced"} (subtle = minimal change, stay close to the original; bold = freely redraw the region).
Follow the edge condition lines for the shape of the new content and the colour condition for its colours.`;
  } else {
    const s = req.subtractSettings;
    task = `You are model_3, an image editing model. REMOVE the content in the masked region.
The edge condition has had the object's edges erased: do not redraw the removed object.
Fill mode: ${s?.fill === "smooth" ? "smooth — fill with a smooth blend of the surrounding colours" : "background — continue the surrounding background (sky, ground, wall, texture) through the region as if the object was never there"}.`;
  }
  const text = await callModel({
    role: "model_3",
    prompt: `${task}\n\n${common}`,
    images: [
      { name: "image.png", dataUrl: req.image },
      { name: "mask.png", dataUrl: req.mask },
      { name: "edges.png", dataUrl: req.edgeCondition },
      { name: "colors.png", dataUrl: req.colorCondition },
    ],
    timeoutMs: 360_000,
  });
  const obj = extractJson(text);
  return {
    svg: sanitizeSvg(obj.svg, w, h),
    summary: typeof obj.summary === "string" ? obj.summary.slice(0, 300) : "",
  };
}
