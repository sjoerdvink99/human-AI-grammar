// Process 1 model steps: model_1 modify, model_2 extract, model_3 extract, model_4 assign.
import { z } from "zod";
import { callModel, type ModelImage } from "../model/provider.ts";
import { encodePng, type Raster } from "./image.ts";

const VISION_SYSTEM =
  "You are a perception component inside an AR scene-reconstruction pipeline. " +
  "Look carefully at every image you are given and answer only through the required JSON structure.";

// ---------- model_1 modify: rgb_frames_1 -> rgb_frames_2 ----------
export interface Enhancement {
  frame: number;
  exposure: number;
  gamma: number;
  contrast: number;
  denoise: number;
}
const EnhancementSchema = z.object({
  frames: z.array(
    z.object({
      frame: z.number().int(),
      exposure: z.number().min(0.5).max(4),
      gamma: z.number().min(0.4).max(2.5),
      contrast: z.number().min(0.5).max(2),
      denoise: z.number().min(0).max(1),
    }),
  ),
});

export async function model1Modify(frames: Raster[]): Promise<{ enhanced: Raster[]; params: Enhancement[] }> {
  const images: ModelImage[] = frames.map((f, i) => ({ name: `frame_${i}.png`, data: encodePng(f) }));
  const out = await callModel({
    role: "model_1 modify",
    system: VISION_SYSTEM,
    prompt:
      `These ${frames.length} frames come from a phone camera scanning an outdoor place. They may be under-exposed and noisy. ` +
      `For each frame choose image-enhancement parameters that make it look naturally exposed and clean for later object recognition: ` +
      `exposure (linear gain, 1 = unchanged), gamma (>1 brightens mid-tones), contrast (1 = unchanged), denoise (0 none … 1 strong). ` +
      `Return one entry per frame, frame = index in file name.`,
    schema: EnhancementSchema,
    images,
  });
  const params = frames.map((_, i) => out.frames.find((p) => p.frame === i) ?? { frame: i, exposure: 1.6, gamma: 1.2, contrast: 1.05, denoise: 0.4 });
  return { enhanced: frames.map((f, i) => applyEnhancement(f, params[i])), params };
}

export function applyEnhancement(r: Raster, p: Enhancement): Raster {
  const { width: w, height: h } = r;
  const src = r.data;
  const out = Buffer.alloc(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let v = src[i + c];
        if (p.denoise > 0) {
          let s = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx, yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
              s += src[(yy * w + xx) * 4 + c];
              n++;
            }
          v = v * (1 - p.denoise) + (s / n) * p.denoise;
        }
        let f = Math.min(1, (v / 255) * p.exposure);
        f = Math.pow(f, 1 / p.gamma);
        f = (f - 0.5) * p.contrast + 0.5;
        out[i + c] = Math.max(0, Math.min(255, Math.round(f * 255)));
      }
      out[i + 3] = 255;
    }
  return { width: w, height: h, data: out };
}

// ---------- model_2 extract: rgb_frames_2 -> inferred_depth_1 ----------
export const DEPTH_GRID_W = 16;
export const DEPTH_GRID_H = 12;
const DepthSchema = z.object({
  frames: z.array(z.object({ frame: z.number().int(), rows: z.array(z.array(z.number().min(0).max(200))) })),
});

export async function model2Extract(frames: Raster[], vfovDeg: number, cameraHeight: number): Promise<number[][][]> {
  const images: ModelImage[] = frames.map((f, i) => ({ name: `frame_${i}.png`, data: encodePng(f) }));
  const out = await callModel({
    role: "model_2 extract",
    system: VISION_SYSTEM,
    prompt:
      `Monocular depth estimation. Each image was taken by a camera about ${cameraHeight.toFixed(1)} m above flat ground, ` +
      `vertical field of view ${vfovDeg.toFixed(0)} degrees, looking roughly horizontally. ` +
      `Divide each image into a grid of ${DEPTH_GRID_H} rows x ${DEPTH_GRID_W} columns (row 0 = top). ` +
      `For each cell give the estimated metric distance in metres along the viewing axis to the surface seen at the cell centre. ` +
      `Use 0 for sky or anything infinitely far. Ground just below the image centre is typically 3-6 m away; ground at the bottom edge about 2-3 m. ` +
      `Return for every frame "rows": ${DEPTH_GRID_H} arrays of ${DEPTH_GRID_W} numbers.`,
    schema: DepthSchema,
    images,
    timeoutMs: 360_000,
  });
  return frames.map((_, i) => normaliseGrid(out.frames.find((f) => f.frame === i)?.rows ?? []));
}

function normaliseGrid(rows: number[][]): number[][] {
  const g: number[][] = [];
  for (let r = 0; r < DEPTH_GRID_H; r++) {
    const src = rows.length ? rows[Math.min(rows.length - 1, Math.floor((r * rows.length) / DEPTH_GRID_H))] : [];
    const row: number[] = [];
    for (let c = 0; c < DEPTH_GRID_W; c++) row.push(src.length ? src[Math.min(src.length - 1, Math.floor((c * src.length) / DEPTH_GRID_W))] : 0);
    g.push(row);
  }
  return g;
}

// ---------- model_3 extract: rgb_frames_2 -> masks_1 ----------
const MaskSchema = z.object({
  frames: z.array(
    z.object({
      frame: z.number().int(),
      objects: z.array(z.object({ polygon: z.array(z.array(z.number().min(0).max(1)).length(2)).min(3).max(24) })).max(20),
    }),
  ),
});

export async function model3Extract(frames: Raster[]): Promise<{ frame: number; polygon: [number, number][] }[]> {
  const images: ModelImage[] = frames.map((f, i) => ({ name: `frame_${i}.png`, data: encodePng(f) }));
  const out = await callModel({
    role: "model_3 extract",
    system: VISION_SYSTEM,
    prompt:
      `Class-agnostic instance segmentation. For each frame, outline every distinct physical object (furniture, trees, posts, ` +
      `structures, bins, rocks, walls, signs …). Do NOT outline the ground, grass, paths or the sky. ` +
      `Give each object as a polygon of 4-16 vertices tracing its silhouette, coordinates normalised to [0,1] ` +
      `(x to the right, y downward, (0,0) = top-left). Be geometrically precise; it is fine to skip objects you cannot see well.`,
    schema: MaskSchema,
    images,
    timeoutMs: 360_000,
  });
  return out.frames.flatMap((f) => f.objects.map((o) => ({ frame: f.frame, polygon: o.polygon as [number, number][] })));
}

// ---------- model_4 assign: object_crops_1 + context_crops_1 -> semantic_labels_1 ----------
const LabelSchema = z.object({ labels: z.array(z.object({ id: z.string(), label: z.string().min(1).max(40) })) });

export async function model4Assign(items: { id: string; image: Buffer }[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const batches: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += 10) batches.push(items.slice(i, i + 10));
  await Promise.all(
    batches.map(async (batch) => {
      const out = await callModel({
        role: "model_4 assign",
        system: VISION_SYSTEM,
        prompt:
          `Each image shows, on the left, a crop of one object (pixels outside the object are grey) and, on the right, ` +
          `a wider context crop around it. Assign each object a short semantic label: a lowercase common noun of 1-3 words ` +
          `(e.g. "bench", "tree", "lamp post", "trash can"). Use the same label for objects of the same kind. ` +
          `The id of each object is its file name without extension.`,
        schema: LabelSchema,
        images: batch.map((b) => ({ name: `${b.id}.png`, data: b.image })),
      });
      for (const l of out.labels) result.set(l.id.replace(/\.png$/, ""), l.label.toLowerCase().trim());
    }),
  );
  return result;
}
