// Model and tool_1 steps of processes 1–3. One function per transformation in the design.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { callModel, withRetry } from "./model.js";
import { composeComposite, maskOverlaySvg, normalizeSvg, renderPng, splitComposite, type Composite } from "./compose.js";
import type { AnswerMatrix, EditOptions, ImageItem, Layout, QuestionGraph, Region } from "../src/types.js";

const VARIATIONS = [
  "a faithful, straightforward rendition",
  "a different composition / camera angle",
  "a different colour palette and lighting",
  "a bolder, more stylised interpretation",
  "a more detailed, busier scene",
  "a minimal, simplified version",
];

function writePng(dir: string, name: string, svg: string): string {
  const p = join(dir, name);
  writeFileSync(p, renderPng(svg));
  return p;
}

// ---------------------------------------------------------------- P1.1 model_1 generate~
/** (r1_1: reference image) + (r2_1: prompt) -> (r3_1: images)* */
export async function generateImages(dir: string, referencePath: string, prompt: string, n: number): Promise<ImageItem[]> {
  const schema = z.object({ svg: z.string().min(20) });
  const one = async (i: number): Promise<ImageItem> => {
    const svg = await withRetry(async () => {
      const out = await callModel({
        role: "model_1",
        cwd: dir,
        images: [referencePath],
        schema,
        prompt:
          `[image 1] is a REFERENCE IMAGE. Draw a new image for this prompt, using the reference for subject, ` +
          `style, palette and composition cues where the prompt does not say otherwise.\n\n` +
          `PROMPT: ${prompt}\n\n` +
          `This is variation ${i + 1}: aim for ${VARIATIONS[i % VARIATIONS.length]}.\n\n` +
          `Output a complete standalone SVG with viewBox="0 0 512 512". Use only shapes, paths, gradients and text; ` +
          `no external images, scripts or fonts. Fill the whole canvas (include a background). ` +
          `Group the main objects in <g> elements with descriptive id attributes.`,
      });
      return normalizeSvg(out.svg);
    });
    return { id: `img${i + 1}`, index: i, svg, versions: [] };
  };
  return Promise.all(Array.from({ length: n }, (_, i) => one(i)));
}

// ---------------------------------------------------------------- P1.2 model_2 extract~
/** (r2_1: prompt) -> (r4_1: requirements)* */
export async function extractRequirements(dir: string, prompt: string): Promise<string[]> {
  const out = await withRetry(() =>
    callModel({
      role: "model_2",
      cwd: dir,
      schema: z.object({ requirements: z.array(z.string().min(2)).min(1).max(10) }),
      prompt:
        `Extract the atomic, visually checkable requirements stated or directly implied by this image prompt. ` +
        `One requirement per entity, attribute, count, relation, action, style or text element. ` +
        `Do not add requirements that are not in the prompt. Short phrases.\n\nPROMPT: ${prompt}`,
    }),
  );
  return [...new Set(out.requirements.map((r) => r.trim()))];
}

// ---------------------------------------------------------------- P1.3 model_2 decompose~
/** (r4_1: requirements)* -> (r5_1: question graphs)* — one dependency graph of yes/no questions per requirement. */
export async function decomposeRequirements(dir: string, requirements: string[]): Promise<QuestionGraph[]> {
  const schema = z.object({
    graphs: z.array(
      z.object({
        requirementIndex: z.number().int(),
        nodes: z.array(z.object({ id: z.string(), question: z.string(), parent: z.string().nullable() })).min(1).max(6),
      }),
    ),
  });
  const out = await withRetry(async () => {
    const res = await callModel({
      role: "model_2",
      cwd: dir,
      schema,
      prompt:
        `Decompose each requirement into a small dependency graph of atomic yes/no questions about an image.\n` +
        `- The root question checks that the entity exists (parent null).\n` +
        `- Child questions check attributes, counts, relations, actions; their parent is the question that must be ` +
        `true for them to make sense (e.g. "Is the cat black?" depends on "Is there a cat?").\n` +
        `- Node ids are short and unique within a graph (q1, q2, ...). Parents must refer to an earlier node.\n` +
        `- Return exactly one graph per requirement, with requirementIndex = its 0-based index.\n\n` +
        `REQUIREMENTS:\n${requirements.map((r, i) => `${i}. ${r}`).join("\n")}`,
    });
    return validateGraphs(res.graphs, requirements);
  });
  return out;
}

export function validateGraphs(
  graphs: { requirementIndex: number; nodes: { id: string; question: string; parent: string | null }[] }[],
  requirements: string[],
): QuestionGraph[] {
  return requirements.map((req, ri) => {
    const g = graphs.find((x) => x.requirementIndex === ri);
    if (!g) throw new Error(`no question graph for requirement ${ri}`);
    const seen = new Set<string>();
    const nodes = g.nodes.map((n) => {
      // Parents must already be seen: guarantees an acyclic graph (a forest).
      const parent = n.parent && seen.has(n.parent) ? `r${ri}.${n.parent}` : null;
      seen.add(n.id);
      return { id: `r${ri}.${n.id}`, question: n.question.trim(), parent };
    });
    if (new Set(nodes.map((n) => n.id)).size !== nodes.length) throw new Error("duplicate question ids");
    return { requirement: req, nodes };
  });
}

// ---------------------------------------------------------------- P1.4 model_3 evaluate (not generative)
/** (r3_1)* + (r5_1)* -> (r6_1: answers)* — yes/no per image × question. */
export async function answerQuestions(dir: string, images: ImageItem[], graphs: QuestionGraph[]): Promise<AnswerMatrix> {
  const questions = graphs.flatMap((g) => g.nodes);
  const schema = z.object({ answers: z.array(z.object({ id: z.string(), answer: z.enum(["yes", "no"]) })) });
  const matrix: AnswerMatrix = {};
  await Promise.all(
    images.map(async (img) => {
      const png = writePng(dir, `${img.id}-eval.png`, img.svg);
      const out = await withRetry(() =>
        callModel({
          role: "model_3",
          cwd: dir,
          images: [png],
          schema,
          prompt:
            `Answer each question about [image 1] with "yes" or "no", judging only what is visible.\n\n` +
            questions.map((q) => `${q.id}: ${q.question}`).join("\n") +
            `\n\nReturn one answer per id, using the ids exactly as given.`,
        }),
      );
      const row: Record<string, "yes" | "no"> = {};
      // Every question gets an answer; missing answers count as "no".
      for (const q of questions) row[q.id] = out.answers.find((a) => a.id === q.id)?.answer ?? "no";
      matrix[img.id] = row;
    }),
  );
  return matrix;
}

// ---------------------------------------------------------------- P1.5 tool_1 evaluate
/** (r5_1)* + (r6_1)* -> (r7_1: scores)* — dependency-aware fraction of questions passed. */
export function scoreImages(graphs: QuestionGraph[], answers: AnswerMatrix): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [imgId, row] of Object.entries(answers)) {
    let total = 0;
    let passed = 0;
    for (const g of graphs) {
      for (const n of g.nodes) {
        total++;
        if (effectivePass(n.id, g, row)) passed++;
      }
    }
    scores[imgId] = total ? passed / total : 0;
  }
  return scores;
}

/** A question passes only if it was answered yes and its parent (recursively) passed. */
export function effectivePass(id: string, g: QuestionGraph, row: Record<string, "yes" | "no">): boolean {
  const n = g.nodes.find((x) => x.id === id);
  if (!n || row[id] !== "yes") return false;
  return n.parent ? effectivePass(n.parent, g, row) : true;
}

// ---------------------------------------------------------------- P1.6 tool_1 compose
/** (r4_1)* + (r5_1)* + (r6_1)* + (r7_1)* -> (r8_1: feedback)* */
export function composeFeedback(graphs: QuestionGraph[], answers: AnswerMatrix, scores: Record<string, number>): Record<string, string> {
  const fb: Record<string, string> = {};
  for (const [imgId, row] of Object.entries(answers)) {
    const lines: string[] = [];
    for (const g of graphs) {
      const failed = g.nodes.filter((n) => !effectivePass(n.id, g, row));
      if (!failed.length) continue;
      lines.push(`- Requirement "${g.requirement}" not met: ` + failed.map((n) => `${n.question} → no`).join("; "));
    }
    const pct = Math.round((scores[imgId] ?? 0) * 100);
    fb[imgId] = lines.length ? `Score ${pct}%. Problems:\n${lines.join("\n")}` : `Score ${pct}%. All requirements satisfied.`;
  }
  return fb;
}

// ---------------------------------------------------------------- P1.7 model_2 modify~
/** (r4_1)* + (r7_1)* + (r8_1)* -> (r9_1: suggested prompts)* — one revised prompt per image. */
export async function revisePrompts(
  dir: string,
  imageIds: string[],
  requirements: string[],
  scores: Record<string, number>,
  feedback: Record<string, string>,
): Promise<Record<string, string>> {
  const schema = z.object({ prompts: z.array(z.object({ imageId: z.string(), prompt: z.string().min(5) })) });
  const out = await withRetry(() =>
    callModel({
      role: "model_2",
      cwd: dir,
      schema,
      prompt:
        `Images were generated for a prompt with these requirements:\n${requirements.map((r) => `- ${r}`).join("\n")}\n\n` +
        `Automatic checking produced this feedback per image:\n` +
        imageIds.map((id) => `[${id}] score ${Math.round((scores[id] ?? 0) * 100)}%\n${feedback[id]}`).join("\n\n") +
        `\n\nFor each image, write a revised instruction that would fix ITS failures while keeping what already works. ` +
        `Make failed requirements explicit and emphatic; do not introduce new content. One prompt per imageId.`,
    }),
  );
  const res: Record<string, string> = {};
  for (const id of imageIds) res[id] = out.prompts.find((p) => p.imageId === id)?.prompt ?? requirements.join(", ");
  return res;
}

// ---------------------------------------------------------------- P2.3–P2.6
export interface EditResult {
  composite: Composite;
  compositePng: string;
  panels: Record<string, string>; // r17
}

/**
 * P2.3 tool_2 compose -> P2.4 model_4 modify~ -> P2.5 tool_2 decompose.
 * (Merging into the gallery, P2.6, is done by the caller with mergeIntoGallery.)
 */
export async function runEdit(
  dir: string,
  images: ImageItem[],
  selectedIds: string[],
  regions: Record<string, Region[]>,
  instruction: string,
  options: EditOptions,
): Promise<EditResult> {
  const composite = composeComposite(images, selectedIds, regions, options.scope); // r14 + r15
  const overlayPath = writePng(dir, `composite-${Date.now()}.png`, maskOverlaySvg(composite));
  const compositePng = `data:image/png;base64,${renderPng(maskOverlaySvg(composite), 900).toString("base64")}`;

  const panels = await withRetry(async () => {
    const edited = await editComposite(dir, composite, overlayPath, instruction, options); // r16
    return splitComposite(edited, composite); // r17
  });
  return { composite, compositePng, panels };
}

/** P2.4 model_4 modify~: (r14_1) + (r15_1) + (r11_1) + (r13_1) -> (r16_1: edited composite) */
async function editComposite(dir: string, c: Composite, overlayPath: string, instruction: string, o: EditOptions): Promise<string> {
  const strength = { subtle: "Make minimal changes.", moderate: "Make clear but contained changes.", strong: "Feel free to redraw the regions substantially." }[o.strength];
  const out = await callModel({
    role: "model_4",
    cwd: dir,
    images: [overlayPath],
    schema: z.object({ svg: z.string().min(20) }),
    prompt:
      `[image 1] shows a composite of ${c.panels.length} image panel(s) with EDIT REGIONS outlined in dashed red ` +
      `(the outlines are NOT part of the image).\n\n` +
      `EDIT INSTRUCTION: ${instruction}\n\n` +
      `Edit regions in composite pixel coordinates:\n` +
      c.mask.map((r, i) => `R${i + 1}: x=${r.x} y=${r.y} w=${r.w} h=${r.h}`).join("\n") +
      `\n\nPanels (each 512×512, own viewBox): ` +
      c.panels.map((p) => `panel-${p.imageId} at x=${p.x} y=${p.y}`).join(", ") +
      `\n\nRules:\n- Apply the instruction consistently in every panel, only inside the edit regions.\n` +
      `- ${strength}\n` +
      (o.preserveStyle ? `- Match the existing drawing style, palette and line weights.\n` : "") +
      `- Return the COMPLETE edited composite SVG. Keep every <svg id="panel-..."> element with its id, x, y, ` +
      `width, height and viewBox unchanged; only change its contents. No scripts, external images or overlays.\n\n` +
      `COMPOSITE SVG:\n${c.svg}`,
  });
  return out.svg;
}

// ---------------------------------------------------------------- P3.1 model_5 translate (not generative)
/** (r3_2: images)* -> (r19_1: layout) */
export async function extractLayout(dir: string, images: ImageItem[]): Promise<Layout> {
  const paths = images.map((img) => writePng(dir, `${img.id}-layout.png`, img.svg));
  const box = z.number().min(0).max(1);
  const schema = z.object({
    images: z.array(
      z.object({
        imageId: z.string(),
        objects: z.array(z.object({ label: z.string(), x: box, y: box, w: box, h: box })).max(20),
      }),
    ),
  });
  const out = await withRetry(() =>
    callModel({
      role: "model_5",
      cwd: dir,
      images: paths,
      schema,
      prompt:
        `For each image, list the distinct visible objects (including background regions such as sky or ground) with ` +
        `axis-aligned bounding boxes in normalized coordinates (x, y = top-left, w, h; all between 0 and 1).\n` +
        `Image ids in order: ${images.map((img, i) => `[image ${i + 1}] = ${img.id}`).join(", ")}.`,
    }),
  );
  // Clamp boxes to the canvas; keep only known image ids.
  return {
    images: images.map((img) => ({
      imageId: img.id,
      objects: (out.images.find((x) => x.imageId === img.id)?.objects ?? []).map((o) => ({
        label: o.label,
        x: o.x,
        y: o.y,
        w: Math.min(o.w, 1 - o.x),
        h: Math.min(o.h, 1 - o.y),
      })),
    })),
  };
}
