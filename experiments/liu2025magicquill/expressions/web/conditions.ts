// tool translate (deterministic) and canvas helpers.
//   process 1: image_1 + brush_strokes* + edit_settings + prompt_1 + edges_1
//              -> edge_condition_1 + color_condition_1 + mask_1  (brush_strokes* and edges_1 are consumed)
//   process 3: image_1 + subtract_strokes* + subtract_settings + edges_1
//              -> subtract_edge_condition_1 + subtract_color_condition_1 + subtract_mask_1
import type { EditSettings, Stroke, SubtractSettings } from "../shared/types.js";
import { convexHull } from "./geometry.js";

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("could not load image"));
    img.src = src;
  });
}

export async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = await loadImage(url);
    const c = makeCanvas(w, h);
    ctx2d(c).drawImage(img, 0, 0, w, h);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, style: string, width: number) {
  ctx.save();
  ctx.strokeStyle = style;
  ctx.fillStyle = style;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (s.points.length === 1) {
    ctx.beginPath();
    ctx.arc(s.points[0].x, s.points[0].y, width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  ctx.restore();
}

function drawMask(w: number, h: number, strokes: Stroke[], shape: "strokes" | "hull", padding: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const ctx = ctx2d(c);
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, w, h);
  for (const s of strokes) drawStroke(ctx, s, "white", s.size + 2 * padding);
  if (shape === "hull") {
    const hull = convexHull(strokes.flatMap((s) => s.points));
    if (hull.length >= 3) {
      ctx.save();
      ctx.fillStyle = "white";
      ctx.strokeStyle = "white";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2 * padding + Math.max(...strokes.map((s) => s.size));
      ctx.beginPath();
      hull.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  return c;
}

/** Copy `src` but keep only pixels where mask is white (mask used as alpha). */
function maskAlpha(mask: HTMLCanvasElement): HTMLCanvasElement {
  const c = makeCanvas(mask.width, mask.height);
  const ctx = ctx2d(c);
  const d = ctx2d(mask).getImageData(0, 0, mask.width, mask.height);
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i + 3] = d.data[i];
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 255;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

export interface Conditions {
  edgeCondition: HTMLCanvasElement;
  colorCondition: HTMLCanvasElement;
  mask: HTMLCanvasElement;
}

/** tool translate for the Add brush (process 1). */
export function translateAdd(image: HTMLCanvasElement, edges: HTMLCanvasElement, strokes: Stroke[], settings: EditSettings): Conditions {
  const { width: w, height: h } = image;
  const mask = drawMask(w, h, strokes, settings.maskShape, settings.maskPadding);
  const alpha = maskAlpha(mask);

  // edge_condition: edges_1 outside the mask, the user's sketch lines inside it.
  const edgeCondition = makeCanvas(w, h);
  const ec = ctx2d(edgeCondition);
  ec.drawImage(edges, 0, 0);
  ec.globalCompositeOperation = "destination-out";
  ec.drawImage(alpha, 0, 0);
  ec.globalCompositeOperation = "destination-over";
  ec.fillStyle = "black";
  ec.fillRect(0, 0, w, h);
  ec.globalCompositeOperation = "source-over";
  for (const s of strokes) if (s.kind === "edge") drawStroke(ec, s, "white", Math.max(2, Math.min(s.size, 4)));

  // color_condition: image_1 with the colour strokes painted in.
  const colorCondition = makeCanvas(w, h);
  const cc = ctx2d(colorCondition);
  cc.drawImage(image, 0, 0);
  for (const s of strokes) if (s.kind === "color") drawStroke(cc, s, s.color, s.size);

  return { edgeCondition, colorCondition, mask };
}

/** tool translate for the Subtract brush (process 3). */
export function translateSubtract(image: HTMLCanvasElement, edges: HTMLCanvasElement, strokes: Stroke[], settings: SubtractSettings): Conditions {
  const { width: w, height: h } = image;
  const mask = drawMask(w, h, strokes, "strokes", settings.maskPadding);
  const alpha = maskAlpha(mask);

  // subtract_edge_condition: edges_1 with the edges under the mask erased.
  const edgeCondition = makeCanvas(w, h);
  const ec = ctx2d(edgeCondition);
  ec.drawImage(edges, 0, 0);
  ec.globalCompositeOperation = "destination-out";
  ec.drawImage(alpha, 0, 0);
  ec.globalCompositeOperation = "destination-over";
  ec.fillStyle = "black";
  ec.fillRect(0, 0, w, h);

  // subtract_color_condition: image_1 with the masked area replaced by a heavy blur of its surroundings.
  const blurred = makeCanvas(w, h);
  const bc = ctx2d(blurred);
  bc.filter = `blur(${Math.max(8, Math.round(Math.max(w, h) / 25))}px)`;
  bc.drawImage(image, 0, 0);
  bc.filter = "none";
  bc.globalCompositeOperation = "destination-in";
  bc.drawImage(alpha, 0, 0);
  const colorCondition = makeCanvas(w, h);
  const cc = ctx2d(colorCondition);
  cc.drawImage(image, 0, 0);
  cc.drawImage(blurred, 0, 0);

  return { edgeCondition, colorCondition, mask };
}

/** Composite the model_3 painting into image_1 only inside the (feathered) mask -> image_2 / refined / subtracted. */
export function compositeResult(
  image: HTMLCanvasElement,
  painting: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  under: HTMLCanvasElement = image, // what shows through transparent parts of the painting inside the mask
): HTMLCanvasElement {
  const { width: w, height: h } = image;
  const feather = makeCanvas(w, h);
  const fc = ctx2d(feather);
  fc.filter = "blur(2px)";
  fc.drawImage(maskAlpha(mask), 0, 0);
  const layer = makeCanvas(w, h);
  const lc = ctx2d(layer);
  lc.drawImage(under, 0, 0);
  lc.drawImage(painting, 0, 0);
  lc.globalCompositeOperation = "destination-in";
  lc.drawImage(feather, 0, 0);
  const out = makeCanvas(w, h);
  const oc = ctx2d(out);
  oc.drawImage(image, 0, 0);
  oc.drawImage(layer, 0, 0);
  return out;
}

export function cloneCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  const n = makeCanvas(c.width, c.height);
  ctx2d(n).drawImage(c, 0, 0);
  return n;
}
