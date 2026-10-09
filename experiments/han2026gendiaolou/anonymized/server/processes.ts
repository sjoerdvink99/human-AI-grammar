// Model operations. One prompt per operation, built only from the representations
// in the state that precedes the step in design.json.
import { z } from "zod";
import { callModel } from "./llm.js";
import { sanitizeSvg } from "./tools.js";
import type { ArtDirection, Focus, RenderRequest, Story } from "../shared/types.js";

const j = (x: unknown) => JSON.stringify(x, null, 2);

// ---------- Process 1: [model_1 generate]~  (r5 + r6) -> r7 ----------
export async function generateSceneCaption(scenePassage: string, sceneSvg: string | null): Promise<string> {
  const out = await callModel(
    "model_1",
    `Write a picture-book caption for one scene. It should read well under the illustration,
tie the passage to what the picture actually shows, and be 1-3 sentences.

Scene passage:
"""${scenePassage}"""

Scene illustration (SVG source; infer what it depicts):
${sceneSvg ?? "(no illustration yet)"}

Return {"caption": string}.`,
    z.object({ caption: z.string().min(1) }),
  );
  return out.caption.trim();
}

// ---------- Process 2: [model_1 generate]~  (r1 + r8) -> r9 ----------
export async function generateText(story: Story, writingRequest: string): Promise<string> {
  const out = await callModel(
    "model_1",
    `You help an author with their story. Follow the author's request and write new text.
Match the story's voice. Return only the new text, not the whole story unless asked.

Story:
"""${story}"""

Author's request: ${writingRequest}

Return {"text": string}.`,
    z.object({ text: z.string().min(1) }),
  );
  return out.text.trim();
}

// ---------- Process 3 ----------
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** [model_1 match]  (r1 + r10 + r11 + r12 + r13) -> r14*. Passages must occur verbatim in r1. */
export async function matchPassages(args: {
  story: Story;
  artDirection: ArtDirection;
  baseSvg: string;
  focus: Focus;
  editRequest: string;
}): Promise<string[]> {
  const out = await callModel(
    "model_1",
    `Find the passages of the story that are relevant to an illustration edit request:
passages describing the depicted moment, the focused characters' appearance, setting, or props.

Story:
"""${args.story}"""

Art direction: ${j(args.artDirection)}
Focused characters: ${j(args.focus.characters)}
Current illustration (SVG): ${args.baseSvg}
Edit request: ${args.editRequest}

Copy each passage VERBATIM (one or two sentences each, at most 6 passages), most relevant first.
Return {"passages": string[]}.`,
    z.object({ passages: z.array(z.string()) }),
  );
  const story = norm(args.story);
  // Enforce the "match" constraint where r14 is produced: keep only verbatim passages.
  const kept = out.passages.map((p) => p.trim()).filter((p) => p && story.includes(norm(p)));
  return Array.from(new Set(kept)).slice(0, 6);
}

/** [model_1 expand]~  (r1 + r10 + r11 + r12 + r13 + r14*) -> r15. */
export async function expandPrompt(args: {
  story: Story;
  artDirection: ArtDirection;
  baseSvg: string;
  focus: Focus;
  editRequest: string;
  matchedPassages: string[];
}): Promise<string> {
  const out = await callModel(
    "model_1",
    `Expand a short illustration edit request into a detailed illustration prompt.
Ground every visual detail in the story passages and character descriptions; describe
composition, characters, poses, setting, lighting and what must change relative to the current picture.

Story (for context):
"""${args.story}"""

Relevant passages:
${args.matchedPassages.map((p) => `- ${p}`).join("\n") || "(none found)"}

Focused characters: ${j(args.focus.characters)}
Art direction: ${j(args.artDirection)}
Current illustration (SVG): ${args.baseSvg}
Edit request: ${args.editRequest}

Return {"prompt": string} (one paragraph, 80-160 words).`,
    z.object({ prompt: z.string().min(1) }),
  );
  return out.prompt.trim();
}

/** [model_1 modify]~  (r15 + r12 + r10 + r11 + r1) -> r16. */
export async function refinePrompt(args: {
  expandedPrompt: string;
  focus: Focus;
  artDirection: ArtDirection;
  baseSvg: string;
  story: Story;
}): Promise<string> {
  const out = await callModel(
    "model_1",
    `Refine an illustration prompt so it is consistent and ready for an illustrator:
- character appearance must match the character profiles exactly (fix contradictions);
- style, palette and mood must follow the art direction;
- nothing may contradict the story;
- keep it concise (40-90 words), concrete and visual, no story narration.

Prompt to refine: ${args.expandedPrompt}
Focused characters: ${j(args.focus.characters)}
Art direction: ${j(args.artDirection)}
Current illustration (SVG): ${args.baseSvg}
Story:
"""${args.story}"""

Return {"prompt": string}.`,
    z.object({ prompt: z.string().min(1) }),
  );
  return out.prompt.trim();
}

// ---------- Process 4: [model_1 modify]~  (r16_2 + r12 + r10) -> r16 ----------
export async function realignPrompt(args: { editedPrompt: string; focus: Focus; artDirection: ArtDirection }): Promise<string> {
  const out = await callModel(
    "model_1",
    `The user hand-edited an illustration prompt. Keep every intention of their edit, but make it
consistent with the character profiles and the art direction, and keep it concise (40-90 words).
Do not undo the user's changes.

User-edited prompt: ${args.editedPrompt}
Focused characters: ${j(args.focus.characters)}
Art direction: ${j(args.artDirection)}

Return {"prompt": string}.`,
    z.object({ prompt: z.string().min(1) }),
  );
  return out.prompt.trim();
}

// ---------- Process 3: [model_2 modify]~  (r18 + r11) -> r19* ----------
const MODE_GUIDE: Record<RenderRequest["mode"], string> = {
  subtle: "Keep the composition and most shapes of the current illustration; change only what the prompt requires.",
  moderate: "Keep the overall layout recognisable but redraw freely where the prompt asks for changes.",
  reimagine: "Use the current illustration only as loose reference; recompose the scene from the prompt.",
};

async function renderOne(req: RenderRequest, index: number): Promise<string> {
  const out = await callModel(
    "model_2",
    `Modify the current illustration according to the request. This is variant ${index + 1} of ${req.variantCount};
make it visibly different from other plausible variants (pose, framing or detail).

Request prompt: ${req.prompt}
Style: ${req.style}
Palette (prefer these colours): ${req.palette.join(", ")}
Edit mode "${req.mode}": ${MODE_GUIDE[req.mode]}

Current illustration (SVG):
${req.baseSvg}

Rules: a single <svg> with xmlns and viewBox="0 0 400 300"; only basic shapes, paths, gradients and groups;
no <script>, no <foreignObject>, no external images or fonts; under 12000 characters.
Return {"svg": string}.`,
    z.object({ svg: z.string().refine((s) => s.includes("<svg") && s.includes("</svg>"), "must contain an <svg> element") }),
  );
  return sanitizeSvg(out.svg);
}

export async function renderVariants(req: RenderRequest): Promise<string[]> {
  const results = await Promise.allSettled(Array.from({ length: req.variantCount }, (_, i) => renderOne(req, i)));
  const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!ok.length) {
    const first = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    throw first.reason;
  }
  return ok;
}
