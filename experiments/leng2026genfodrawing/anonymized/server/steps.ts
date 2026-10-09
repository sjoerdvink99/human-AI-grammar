// Model steps. One function per [model op] in design.json; each prompt is built only from the
// representations in the state that precedes the step.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { callModel, extractJson, type ModelRole } from "./provider.ts";
import {
  Box, Brief, Concept, ConceptFeedback, CopyRequest, Layout, ProductMask, StyleSpec, formatSize,
  type LayoutBox,
} from "../shared/schemas.ts";
import { selectTopTexts, selectValidSvgs, sanitizeSvg } from "./tools.ts";

// ---------- helpers ----------

const SYSTEM: Record<ModelRole, string> = {
  model_1:
    "You are a precise visual segmentation model. You look at an image and output the outline polygon of the object inside a given region. Output only JSON.",
  model_2:
    "You are a senior advertising creative director and copywriter who designs product posters. You follow the brief exactly and output only JSON matching the requested shape, with no commentary.",
  model_3:
    "You are a strict advertising-copy evaluator. You score candidate texts for how well they fit a concept and brief. Output only JSON.",
  model_4:
    "You are a generative background illustrator that paints poster backgrounds as hand-written SVG code. You output exactly one complete <svg> element and nothing else.",
  model_5:
    "You are an image harmonisation model. You adapt an SVG poster background so that it fits a product photo and leaves readable space for text. You output exactly one complete <svg> element and nothing else.",
};

async function json<T>(role: ModelRole, prompt: string, schema: z.ZodType<T>, images?: { files: string[]; dir: string }): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({
      role,
      system: SYSTEM[role],
      prompt: attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${String(lastErr).slice(0, 300)}). Output valid JSON only.`,
      images: images?.files,
      imageDir: images?.dir,
    });
    try {
      return schema.parse(extractJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`${role} returned invalid output: ${String(lastErr).slice(0, 400)}`);
}

function writeImages(dataUrls: Record<string, string>): { files: string[]; dir: string; byName: Record<string, string> } {
  const dir = mkdtempSync(path.join(tmpdir(), "systemx-"));
  const byName: Record<string, string> = {};
  for (const [name, url] of Object.entries(dataUrls)) {
    const m = url.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
    if (!m) throw new Error(`${name} is not a PNG/JPEG/WebP data URL`);
    const file = path.join(dir, `${name}.${m[1] === "jpeg" ? "jpg" : m[1]}`);
    writeFileSync(file, Buffer.from(m[2], "base64"));
    byName[name] = file;
  }
  return { files: Object.values(byName), dir, byName };
}

const briefText = (b: Brief) =>
  `Product: ${b.productName}\nDescription: ${b.productDescription}\nAudience: ${b.audience || "general"}\nGoal: ${b.goal || "awareness"}\nTone: ${b.tone}\nFormat: ${b.format}`;
const conceptText = (c: Concept) =>
  `Concept "${c.title}": ${c.keyMessage}\nVisual direction: ${c.visualDirection}\nMood: ${c.mood}\nPalette: ${c.palette.join(", ")}`;
const copyRequestText = (r: CopyRequest) =>
  `Language: ${r.language}\nTone: ${r.tone}\nMax headline words: ${r.maxHeadlineWords}\nMust include: ${r.mustInclude || "-"}\nAvoid: ${r.avoid || "-"}`;

// ---------- P1.2 model_1 extract: r1 + r2 → r3 + r4 ----------

export async function extractProduct(input: { sourceImage: string; width: number; height: number; region: Box }) {
  const { region, width, height } = input;
  const img = writeImages({ source: input.sourceImage });
  const nx = (v: number) => (v / width).toFixed(3), ny = (v: number) => (v / height).toFixed(3);
  const prompt = `The image is ${width}x${height} px. The user selected the region x=${nx(region.x)}..${nx(region.x + region.w)}, y=${ny(region.y)}..${ny(region.y + region.h)} (normalized 0..1 to the full image).
Find the main product/object inside that region and trace its outline tightly, following its silhouette.
Return {"polygon":[{"x":0.41,"y":0.22}, ...]} with 16 to 60 points in order around the outline, coordinates normalized 0..1 to the FULL image and inside the selected region.`;
  try {
    const mask = await json("model_1", prompt, ProductMask, img);
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const x0 = region.x / width, x1 = (region.x + region.w) / width, y0 = region.y / height, y1 = (region.y + region.h) / height;
    return {
      productMask: { polygon: mask.polygon.map((p) => ({ x: clamp(p.x, x0, x1), y: clamp(p.y, y0, y1) })) },
      fallback: false,
    };
  } catch (e) {
    // Visible fallback: rectangular mask of the selection, flagged so the UI can warn.
    const x0 = region.x / width, x1 = (region.x + region.w) / width, y0 = region.y / height, y1 = (region.y + region.h) / height;
    return {
      productMask: { polygon: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] },
      fallback: true,
      error: String(e),
    };
  }
}

// ---------- P1.4 / P2.2 model_2 generate: concepts ----------

export async function generateConcepts(input: { productCutout: string; brief: Brief; currentConcept?: Concept; feedback?: z.infer<typeof ConceptFeedback> }) {
  const img = writeImages({ product: input.productCutout });
  const revision = input.feedback && input.currentConcept
    ? `\n\nThe user wants to revise the current concept.\nCurrent concept:\n${conceptText(input.currentConcept)}\nFeedback: ${input.feedback.feedback}\nKeep: ${input.feedback.keep || "-"}\nChange: ${input.feedback.change || "-"}\nGenerate revised alternatives that respond to this feedback.`
    : "";
  const prompt = `The image shows the product (cut out on a transparent background).
Brief:
${briefText(input.brief)}${revision}

Propose 6 distinct poster design concepts. Return {"concepts":[{"title":"...","keyMessage":"...","visualDirection":"...","mood":"...","palette":["#RRGGBB", ...2-5 colors]}]}.`;
  const out = await json("model_2", prompt, z.object({ concepts: z.array(Concept).min(3).max(8) }), img);
  return out.concepts;
}

// ---------- P1.5 / P2.3 model_2 select: concepts* → shortlist* ----------

export async function shortlistConcepts(input: { productCutout: string; brief: Brief; concepts: Concept[]; feedback?: z.infer<typeof ConceptFeedback> }) {
  const img = writeImages({ product: input.productCutout });
  const list = input.concepts.map((c, i) => `[${i}] ${conceptText(c)}`).join("\n\n");
  const prompt = `The image shows the product.
Brief:
${briefText(input.brief)}${input.feedback ? `\nUser feedback to satisfy: ${input.feedback.feedback}` : ""}

Candidate concepts:
${list}

Select the 3 strongest, most distinct concepts for this product and brief. Return {"selected":[{"index":0,"rationale":"one sentence why"}]}.`;
  const out = await json("model_2", prompt, z.object({ selected: z.array(z.object({ index: z.number().int(), rationale: z.string() })).min(1).max(4) }), img);
  const seen = new Set<number>();
  return out.selected
    .filter((s) => s.index >= 0 && s.index < input.concepts.length && !seen.has(s.index) && seen.add(s.index))
    .map((s) => ({ ...input.concepts[s.index], rationale: s.rationale.slice(0, 300) }));
}

// ---------- P1.8 → P1.12 copy pipeline ----------

export async function generateHeadlines(input: { brief: Brief; concept: Concept; copyRequest: CopyRequest }) {
  const prompt = `Brief:\n${briefText(input.brief)}\n\n${conceptText(input.concept)}\n\nCopy requirements:\n${copyRequestText(input.copyRequest)}

Write 12 varied poster headline candidates. Return {"headlines":["...", ...]}.`;
  const out = await json("model_2", prompt, z.object({ headlines: z.array(z.string().min(1).max(160)).min(4).max(20) }));
  // Enforce the representation constraint where it is produced.
  const max = input.copyRequest.maxHeadlineWords;
  const avoid = input.copyRequest.avoid.toLowerCase().split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  return out.headlines
    .map((h) => h.trim().replace(/^["“]|["”]$/g, ""))
    .filter((h) => h.split(/\s+/).length <= max && !avoid.some((a) => h.toLowerCase().includes(a)));
}

/** model_3 translate: r10 headlines* → r11 numeric scores*. */
export async function scoreHeadlines(input: { brief: Brief; concept: Concept; copyRequest: CopyRequest; headlines: string[] }) {
  const prompt = `Brief:\n${briefText(input.brief)}\n\n${conceptText(input.concept)}\n\nCopy requirements:\n${copyRequestText(input.copyRequest)}

Score each headline from 0 to 1 for fit with concept, brief and requirements, memorability and clarity.
${input.headlines.map((h, i) => `[${i}] ${h}`).join("\n")}

Return {"scores":[0.7, ...]} with exactly ${input.headlines.length} numbers in the same order.`;
  const out = await json("model_3", prompt, z.object({ scores: z.array(z.number().min(0).max(1)).length(input.headlines.length) }));
  return out.scores;
}

export async function extractKeywords(input: { brief: Brief; concept: Concept; copyRequest: CopyRequest; topHeadlines: string[] }) {
  const prompt = `Brief:\n${briefText(input.brief)}\n\n${conceptText(input.concept)}\n\nTop headlines:\n${input.topHeadlines.map((h) => `- ${h}`).join("\n")}

Extract 6 to 10 short keywords or key phrases (1-3 words) that carry the selling ideas in these headlines. Return {"keywords":["...", ...]}.`;
  const out = await json("model_2", prompt, z.object({ keywords: z.array(z.string().min(1).max(40)).min(3).max(12) }));
  return out.keywords;
}

export async function expandKeywords(input: { brief: Brief; concept: Concept; copyRequest: CopyRequest; topHeadlines: string[]; keywords: string[] }) {
  const prompt = `Brief:\n${briefText(input.brief)}\n\n${conceptText(input.concept)}\n\nCopy requirements:\n${copyRequestText(input.copyRequest)}
Headlines in play:\n${input.topHeadlines.map((h) => `- ${h}`).join("\n")}
Keywords:\n${input.keywords.join(", ")}

Expand the keywords into 8 supporting poster lines: sub-headlines, short body lines (max 18 words) and calls to action. Return {"lines":["...", ...]}.`;
  const out = await json("model_2", prompt, z.object({ lines: z.array(z.string().min(1).max(200)).min(3).max(14) }));
  return out.lines.map((l) => l.trim());
}

/** Runs P1.8 → P1.12 in order and returns every intermediate representation. */
export async function copyPipeline(input: { brief: Brief; concept: Concept; copyRequest: CopyRequest }) {
  const headlines = await generateHeadlines(input); // r10
  if (headlines.length === 0) throw new Error("No headline met the copy requirements; loosen them and retry.");
  const headlineScores = await scoreHeadlines({ ...input, headlines }); // r11
  const topHeadlines = selectTopTexts(headlines, headlineScores, 5); // r12 (tool_1)
  const keywords = await extractKeywords({ ...input, topHeadlines }); // r13
  const supportCopy = await expandKeywords({ ...input, topHeadlines, keywords }); // r14
  return { headlines, headlineScores, topHeadlines, keywords, supportCopy };
}

// ---------- P3.2 model_2 modify: polish edited copy ----------

export async function polishCopy(input: { headline: string; copyLines: string[]; copyRequest: CopyRequest }) {
  const prompt = `Headline: ${input.headline}
The user edited these supporting lines and the copy requirements. Polish each line so it respects the requirements, keeping the user's intent and edits, and the same number of lines in the same order.
Requirements:\n${copyRequestText(input.copyRequest)}
Lines:\n${input.copyLines.map((l, i) => `[${i}] ${l}`).join("\n")}

Return {"lines":["...", ...]} with exactly ${input.copyLines.length} lines.`;
  const out = await json("model_2", prompt, z.object({ lines: z.array(z.string().min(1).max(200)).length(input.copyLines.length) }));
  return out.lines;
}

// ---------- P1.14 model_2 generate: layout ----------

export async function generateLayout(input: { productCutout: string; productAspect: number; format: Brief["format"]; headline: string; copyLines: string[] }) {
  const img = writeImages({ product: input.productCutout });
  const { w, h } = formatSize(input.format);
  const prompt = `The image shows the product cut-out (aspect width/height = ${input.productAspect.toFixed(2)}).
Design a poster layout for a ${w}x${h} canvas. Elements:
- one box with role "product" (id "product"), keep its aspect close to the product's aspect relative to the canvas
- one box with role "headline" (id "headline"), text: ${JSON.stringify(input.headline)}
${input.copyLines.map((l, i) => `- one box with role "copy" (id "copy_${i}"), text: ${JSON.stringify(l)}`).join("\n")}
Coordinates x, y, w, h are normalized 0..1 to the canvas (x,y = top-left). Boxes must not overlap and must stay inside the canvas with margins. Choose align and a text color (#RRGGBB) per box.
Return {"boxes":[{"id":"product","role":"product","x":0.1,"y":0.3,"w":0.5,"h":0.4,"align":"center","color":"#000000"}, ...]}.`;
  const out = await json("model_2", prompt, Layout, img);
  const texts: Record<string, string> = { headline: input.headline };
  input.copyLines.forEach((l, i) => (texts[`copy_${i}`] = l));
  const boxes: LayoutBox[] = out.boxes.map((b) => {
    const bw = Math.min(b.w, 1), bh = Math.min(b.h, 1);
    return { ...b, w: bw, h: bh, x: Math.min(Math.max(b.x, 0), 1 - bw), y: Math.min(Math.max(b.y, 0), 1 - bh), text: b.role === "product" ? undefined : texts[b.id] ?? b.text };
  });
  if (!boxes.some((b) => b.role === "product")) throw new Error("layout is missing the product box");
  return { boxes };
}

// ---------- P1.18 model_2 compose: background prompt ----------

export async function composeBackgroundPrompt(input: {
  productCutout: string; headline: string; copyLines: string[]; layout: Layout; sketch: string; styleSpec: z.infer<typeof StyleSpec>;
}) {
  const img = writeImages({ product: input.productCutout, sketch: input.sketch });
  const prompt = `Image "product" is the product cut-out. Image "sketch" is the user's rough drawing of the poster background over the layout (light grey boxes are placeholders; the user's strokes show intended shapes, colours and composition).
Headline: ${input.headline}
Supporting lines: ${input.copyLines.join(" | ")}
Layout boxes (normalized): ${JSON.stringify(input.layout.boxes.map(({ text: _t, ...b }) => b))}
Style: ${input.styleSpec.style}; mood: ${input.styleSpec.mood || "-"}; colours: ${input.styleSpec.colors || "-"}; avoid: ${input.styleSpec.avoid || "-"}

Write one detailed prompt (80-160 words) for a background generator: describe the background only (no text, no product), follow the sketch's composition, keep calm low-detail areas behind the text boxes, and complement the product's colours. Return {"prompt":"..."}.`;
  const out = await json("model_2", prompt, z.object({ prompt: z.string().min(20).max(2000) }), img);
  return out.prompt;
}

// ---------- P1.19 / P4.2 model_4 generate: backgrounds (SVG) → tool_1 select ----------

const VARIATIONS = [
  "Interpret the prompt faithfully.",
  "Interpret the prompt with a bolder, more graphic composition.",
  "Interpret the prompt with softer, more atmospheric shapes.",
  "Interpret the prompt with an unexpected but fitting twist.",
];

export async function generateBackgrounds(input: { productCutout: string; layout: Layout; sketch: string; bgPrompt: string; format: Brief["format"]; count?: number }) {
  const { w, h } = formatSize(input.format);
  const img = writeImages({ product: input.productCutout, sketch: input.sketch });
  const n = Math.min(Math.max(input.count ?? 3, 1), 4);
  const make = (i: number) =>
    callModel({
      role: "model_4",
      system: SYSTEM.model_4,
      images: img.files,
      imageDir: img.dir,
      prompt: `Image "sketch" shows the intended composition; image "product" shows the product that will be placed later (do not draw it).
Layout boxes (normalized, product and text go here later): ${JSON.stringify(input.layout.boxes.map(({ text: _t, ...b }) => b))}
Background prompt: ${input.bgPrompt}
${VARIATIONS[i]}
Paint the background as a single SVG with viewBox="0 0 ${w} ${h}". Use shapes, gradients and filters only; no text, no <image>, no scripts, no external references. Keep it under 25 KB. Output only the <svg>…</svg>.`,
    });
  const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => make(i)));
  const raw = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : [])); // r21
  const errors = settled.flatMap((s) => (s.status === "rejected" ? [String(s.reason)] : []));
  const valid = selectValidSvgs(raw, w, h); // r22 (tool_1)
  return { generated: raw.length, backgrounds: valid, errors };
}

// ---------- P1.22 model_5 translate: harmonise chosen background ----------

export async function harmonizeBackground(input: { productCutout: string; background: string; layout: Layout; format: Brief["format"] }) {
  const { w, h } = formatSize(input.format);
  const img = writeImages({ product: input.productCutout });
  const textBoxes = input.layout.boxes.filter((b) => b.role !== "product").map(({ text: _t, ...b }) => b);
  const productBox = input.layout.boxes.find((b) => b.role === "product");
  const prompt = `Image "product" is the product cut-out that will be placed at ${JSON.stringify(productBox)} (normalized).
Text boxes (normalized) with their text colour: ${JSON.stringify(textBoxes)}
Here is the chosen background SVG:
${input.background}

Rewrite this SVG so that (1) its colours harmonise with the product photo, (2) the area under each text box has enough contrast with that box's text colour, (3) a subtle ground/shadow area sits under the product box. Keep the composition recognisably the same. viewBox="0 0 ${w} ${h}". Output only the <svg>…</svg>.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ role: "model_5", system: SYSTEM.model_5, prompt, images: img.files, imageDir: img.dir });
    const svg = sanitizeSvg(text, w, h);
    if (svg) return svg;
  }
  throw new Error("model_5 did not return a valid SVG");
}
