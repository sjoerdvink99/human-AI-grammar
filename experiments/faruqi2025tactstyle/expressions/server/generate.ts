import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Heightfield, HeightfieldRequest } from "../shared/types.ts";
import { HEIGHTFIELD_SIZE } from "../shared/types.ts";
import { digitsToGrid, gridToDigits } from "../shared/grid.ts";
import { decode } from "../shared/modifiedVae.ts";
import { callModelJson } from "./llm.ts";

/**
 * [model generate]~ in processes 2 and 3:
 * (colored_mesh + texture_prompt + magnification + vae_weights) -> heightfield
 * Prompt is built from the texture prompt, the colored mesh summary and the trained weights.
 * (magnification is carried forward to the displacement step; it does not affect the heightfield.)
 */
export async function generateHeightfield(req: HeightfieldRequest): Promise<Heightfield> {
  const { texture, coloredMesh, weights } = req;
  const baseline = decode(texture.lum, weights);
  const imagePaths: string[] = [];
  if (texture.imageDataUrl?.startsWith("data:image/png;base64,") && process.env.MODEL_SEES_IMAGES !== "0") {
    const file = path.resolve("data/tmp", `texture-${crypto.randomUUID()}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(texture.imageDataUrl.split(",")[1], "base64"));
    imagePaths.push(file);
  }
  const N = HEIGHTFIELD_SIZE;
  const prompt = `You are the generator of a trained texture-to-heightfield model. Given a texture image, produce the tactile heightfield a 3D-printed surface should have so that touching it feels like the texture looks.

TEXTURE PROMPT "${texture.name}"
mean colour RGB: ${texture.meanRgb.map((v) => Math.round(v)).join(", ")}
luminance ${texture.lum.size}x${texture.lum.size} (0 dark .. 9 bright):
${gridToDigits(texture.lum).join("\n")}

TRAINED DECODER WEIGHTS (vae_weights): ${JSON.stringify({ w_lum: weights.w_lum, w_edge: weights.w_edge, w_local: weights.w_local, blur_radius: weights.blur_radius, contrast: weights.contrast, bias: weights.bias, gamma: weights.gamma })}
Decoder baseline for this texture using those weights (${N}x${N}, 0 low .. 9 high):
${gridToDigits(baseline).join("\n")}

TARGET SURFACE (colored mesh): ${coloredMesh.vertexCount} vertices, ${coloredMesh.faceCount} faces, size ${coloredMesh.sizeMm.map((v) => v.toFixed(0)).join(" x ")} mm, texture covers ${(coloredMesh.coloredFraction * 100).toFixed(0)}% of the surface.

Rules:
- Output a ${N}x${N} heightfield, values 0 (lowest, recessed) to 9 (highest, raised).
- It must tile seamlessly (left edge continues into right edge, top into bottom).
- Raise the parts of the texture that would physically stand out (bricks vs mortar, bumps, ridges, fibres); recess grooves, gaps and cracks. Use the decoder baseline as a starting point but correct it where its relief is physically implausible.
- Use the full range 0..9 and keep structures at least 2 cells wide so they print.

Reply with only JSON: {"description":"one sentence about the relief","heightfield":["${"0".repeat(N)}", ... ${N} strings of ${N} digits]}`;
  try {
    return await callModelJson({ op: "generate heightfield", prompt, imagePaths }, (raw) => {
      const r = raw as { heightfield?: unknown; description?: unknown };
      return { grid: digitsToGrid(r.heightfield, N), description: String(r.description ?? "") };
    });
  } finally {
    for (const f of imagePaths) fs.rmSync(f, { force: true });
  }
}
