// model_2 generate (processes 1, 5, 7): prompt (+ attention_factors) → image + cross_attention.
// The "image model" is realised by Claude drawing an SVG and reporting, for every prompt token,
// where in the picture that token's content was placed (its cross-attention).
import { z } from "zod";
import { callModel } from "./provider.ts";
import { sanitizeSvg } from "../tools/svg.ts";
import { tokenize } from "../../shared/attention.ts";
import type { CrossAttention, Generation } from "../../shared/types.ts";

const unit = z.number().min(-0.5).max(1.5);
const GenerateOutput = z.object({
  svg: z.string().min(20),
  attention: z.array(
    z.object({
      token: z.number().int().min(0),
      regions: z.array(z.object({ cx: unit, cy: unit, rx: z.number().min(0).max(1.5), ry: z.number().min(0).max(1.5), w: z.number().min(0).max(1) })).max(6),
    }),
  ),
});

const SYSTEM = `You are an image-generation model that renders images as SVG and exposes its token-level cross-attention.
Draw a rich, colourful, well-composed SVG illustration (viewBox "0 0 512 512", no text, no external resources,
no scripts; gradients, filters and many shapes are welcome) that depicts the prompt and reflects every style modifier
(medium, lighting, colours, mood, detail level) as far as SVG allows.

Then report cross-attention: for EVERY token index listed, give 0-4 elliptical regions in normalised image coordinates
(cx, cy, rx, ry in 0..1, origin top-left) with weight w in 0..1 describing where that token influenced the picture.
Subject nouns attend to where the object is drawn. Style/lighting/colour/quality modifiers attend broadly (large regions)
with weight proportional to how much they actually changed the image. Function words ("a", "of", "the", "in")
get no regions or very low weight. Be honest: a token you could not express visually gets low weight.`;

function factorText(tokens: ReturnType<typeof tokenize>, factors?: Record<number, number>): string {
  if (!factors || !Object.keys(factors).length) return "";
  const lines = Object.entries(factors)
    .map(([i, f]) => ({ t: tokens[Number(i)], f }))
    .filter((x) => x.t)
    .map(({ t, f }) => `- token ${t.index} "${t.text}": attention factor ${f.toFixed(2)} (${f > 1 ? "make this concept much more prominent/larger/stronger" : f < 1 ? (f === 0 ? "remove this concept entirely" : "make this concept weaker/smaller/subtler") : "unchanged"})`);
  return `\n\nAttention re-weighting (1.0 = normal emphasis). Re-render the image applying these factors; keep the overall composition similar otherwise:\n${lines.join("\n")}`;
}

export async function generateImage(prompt: string, attentionFactors?: Record<number, number>): Promise<Generation> {
  const tokens = tokenize(prompt);
  if (!tokens.length) throw new Error("prompt has no tokens");
  const tokenList = tokens.map((t) => `${t.index}:${t.text}`).join(" ");
  const out = await callModel({
    role: "model_2",
    system: SYSTEM,
    prompt: `Prompt: ${prompt}\n\nTokens (index:text): ${tokenList}${factorText(tokens, attentionFactors)}`,
    schema: GenerateOutput,
    timeoutMs: 300_000,
  });
  const svg = sanitizeSvg(out.svg);
  const regions: CrossAttention["regions"] = tokens.map(() => []);
  for (const a of out.attention) {
    if (a.token >= tokens.length) continue;
    regions[a.token] = a.regions.map((r) => ({
      cx: clamp01(r.cx), cy: clamp01(r.cy), rx: clamp(r.rx, 0.02, 1), ry: clamp(r.ry, 0.02, 1), w: clamp01(r.w),
    }));
  }
  return { svg, crossAttention: { tokens, regions } };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
