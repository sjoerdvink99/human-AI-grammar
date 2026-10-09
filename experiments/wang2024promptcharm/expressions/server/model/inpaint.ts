// model_3 modify (process 8): image + inpainting_mask + inpainting_prompt → image_2.
// The model repaints the image; compositeInpaint() then keeps every pixel outside the mask from
// the original, so the mask constraint is enforced in code.
import { z } from "zod";
import { callModel } from "./provider.ts";
import { compositeInpaint, maskBounds, sanitizeSvg, SIZE } from "../tools/svg.ts";
import type { InpaintingMask } from "../../shared/types.ts";

const InpaintOutput = z.object({ svg: z.string().min(20) });

const SYSTEM = `You are an inpainting model working on SVG images (viewBox "0 0 ${SIZE} ${SIZE}").
You receive an SVG, a masked region, and an instruction. Return a complete SVG of the same size in which the content
inside the masked region is redrawn according to the instruction, blending with the surrounding colours, style and
lighting. Content outside the mask will be discarded, so focus on the masked region, but draw slightly beyond its
edges for a seamless blend. No text, scripts, or external resources.`;

export async function inpaint(svg: string, mask: InpaintingMask, inpaintingPrompt: string): Promise<string> {
  const b = maskBounds(mask);
  if (!b) throw new Error("inpainting mask is empty");
  const out = await callModel({
    role: "model_3",
    system: SYSTEM,
    prompt: `Instruction: ${inpaintingPrompt}\n\nMasked region bounding box (pixels): x=${b.x}, y=${b.y}, width=${b.w}, height=${b.h}.\n\nCurrent SVG:\n${svg}`,
    schema: InpaintOutput,
    timeoutMs: 300_000,
  });
  return compositeInpaint(svg, sanitizeSvg(out.svg), mask);
}
