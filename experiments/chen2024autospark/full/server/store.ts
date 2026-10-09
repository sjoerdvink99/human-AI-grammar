// JSON-file persistence of the whole application state + image file helpers.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import type { AppState, Car, FeedbackRecord, ImageItem } from "../shared/types.ts";
import { CAR_SPECS, renderCarSvg } from "./seed/cars.ts";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const IMAGE_DIR = path.join(DATA_DIR, "images");
export const RASTER_DIR = path.join(DATA_DIR, "raster");
export const TMP_DIR = path.join(DATA_DIR, "tmp");
const STATE_FILE = path.join(DATA_DIR, "state.json");
for (const d of [IMAGE_DIR, RASTER_DIR, TMP_DIR]) fs.mkdirSync(d, { recursive: true });

export const newId = (prefix: string) => `${prefix}_${crypto.randomBytes(4).toString("hex")}`;

function initialState(): AppState {
  return {
    prep: { stage: "empty", extracted: [], filtered: [], consolidated: [], recordWords: {}, minCount: 2, log: [] },
    network: null,
    images: [],
    map: { version: 0, nodes: [] },
    mapHistory: [],
    recommendedImageIds: [],
    kanseiPath: [],
    referenceFeatures: [],
    importedFeatures: [],
    candidateFeatures: [],
    importedFeatureSelection: [],
    suggestedPrompt: null,
    prompts: [],
    generatedImageIds: [],
    round: 0,
    textEmbeddings: {},
  };
}

export let state: AppState = fs.existsSync(STATE_FILE)
  ? (JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as AppState)
  : initialState();

export function save() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
}

export function resetSession() {
  // keep prep + network + dataset images; clear the ideation session
  const keep = state;
  state = {
    ...initialState(),
    prep: keep.prep,
    network: keep.network,
    images: keep.images.filter((i) => i.kind === "dataset"),
    textEmbeddings: keep.textEmbeddings,
  };
  save();
}

/** automotive_feedback_1 */
export function loadFeedback(): FeedbackRecord[] {
  const p = path.join(DATA_DIR, "seed", "feedback.json");
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

/** car_images_1: make sure every seed car has an image file + ImageItem */
export function ensureDatasetImages(): Car[] {
  const cars: Car[] = [];
  for (const spec of CAR_SPECS) {
    const id = `car_${spec.id}`;
    const file = `${id}.svg`;
    if (!fs.existsSync(path.join(IMAGE_DIR, file))) fs.writeFileSync(path.join(IMAGE_DIR, file), renderCarSvg(spec));
    if (!state.images.find((i) => i.id === id))
      state.images.push({ id, kind: "dataset", name: spec.name, file, mime: "image/svg+xml", carId: spec.id });
    cars.push({ id: spec.id, name: spec.name, bodyStyle: spec.bodyStyle, imageId: id });
  }
  save();
  return cars;
}

export function getImage(id: string): ImageItem {
  const img = state.images.find((i) => i.id === id);
  if (!img) throw new Error(`unknown image ${id}`);
  return img;
}

export function addImage(item: Omit<ImageItem, "file">, data: Buffer | string, ext: string): ImageItem {
  const full: ImageItem = { ...item, file: `${item.id}.${ext}` };
  fs.writeFileSync(path.join(IMAGE_DIR, full.file), data);
  state.images.push(full);
  return full;
}

export function readImageSvgOrDataUri(img: ImageItem): string {
  const buf = fs.readFileSync(path.join(IMAGE_DIR, img.file));
  if (img.mime === "image/svg+xml") return `data:image/svg+xml;base64,${buf.toString("base64")}`;
  return `data:${img.mime};base64,${buf.toString("base64")}`;
}

/** Render an SVG string to PNG (throws if the SVG is invalid). */
export function svgToPng(svg: string, width = 512): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "white" }).render().asPng();
}

/** Absolute path of a PNG version of an image so the vision models can read it. */
export function rasterPath(img: ImageItem): string {
  if (img.mime !== "image/svg+xml") return path.join(IMAGE_DIR, img.file);
  const out = path.join(RASTER_DIR, `${img.id}.png`);
  if (!fs.existsSync(out)) fs.writeFileSync(out, svgToPng(fs.readFileSync(path.join(IMAGE_DIR, img.file), "utf8")));
  return out;
}

/** Natural size of an image (for SVG wrappers used by masking). */
export function imageSize(img: ImageItem): { w: number; h: number } {
  const buf = fs.readFileSync(path.join(IMAGE_DIR, img.file));
  if (img.mime === "image/svg+xml") {
    const s = buf.toString("utf8");
    const vb = s.match(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
    if (vb) return { w: +vb[1], h: +vb[2] };
    const w = s.match(/width="([\d.]+)/), h = s.match(/height="([\d.]+)/);
    return { w: w ? +w[1] : 512, h: h ? +h[1] : 512 };
  }
  if (img.mime === "image/png") return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  // JPEG: scan for SOF marker
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return { w: 512, h: 512 };
}
