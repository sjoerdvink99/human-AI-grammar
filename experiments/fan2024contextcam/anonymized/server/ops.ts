// One function per model operation in design.json. Each prompt is built only from the
// representations present in the state that precedes the operation.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callModel, callModelJson } from "./llm.js";
import { ROLES } from "./roles.js";
import { restoreBase, sanitizeSvg, stripBase } from "../shared/svg.js";
import { obj, str, strList, validateEditType, validateProfile, validateScores, validateSelection } from "./validate.js";
import { EDIT_TYPES, type EditType, type ImagePrompts, type Profile, type TermRecord, type TermScores, type TermSelection } from "../shared/types.js";

const UPLOAD_DIR = join(tmpdir(), "system-x-uploads");

/** Visual artifact → prompt text (compact SVG) + optional raster file the model may Read. */
function visualContext(svg: string): { text: string; readFiles?: string[]; data?: string } {
  const { compact, data } = stripBase(svg);
  if (!data) return { text: `SVG source of the image:\n${compact}` };
  const m = data.match(/^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/);
  if (!m) return { text: `SVG source of the image:\n${compact}`, data };
  mkdirSync(UPLOAD_DIR, { recursive: true });
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  const file = join(UPLOAD_DIR, `${createHash("sha1").update(m[2]).digest("hex")}.${ext}`);
  if (!existsSync(file)) writeFileSync(file, Buffer.from(m[2], "base64"));
  return {
    text:
      `The image is an SVG whose base layer is a raster photo/picture stored at ${file} (read it with the Read tool to see it). ` +
      `In the SVG source below its data is replaced by the placeholder BASE_IMAGE_DATA.\n${compact}`,
    readFiles: [file],
    data,
  };
}

const termList = (rec: TermRecord) => rec.terms.map((t) => `- ${t.term} (count ${t.count})`).join("\n");

// ---------- model_1 ----------

/** model_1 assign: (r1|r23 + r24?) + r2 → r3 relevance + r4 concreteness. */
export async function model1Assign(input: { instruction: string; record: TermRecord; imageDescription?: string }): Promise<TermScores> {
  const prompt = [
    `Instruction from the user:\n"""${input.instruction}"""`,
    input.imageDescription ? `Description of the image the instruction refers to:\n"""${input.imageDescription}"""` : "",
    `Candidate terms:\n${termList(input.record)}`,
    `For EVERY candidate term assign two numbers in [0,1]:`,
    `- relevance: how central the term is to what the user wants`,
    `- concreteness: how easily the term can be drawn as a recognisable visual (objects high, abstractions low)`,
    `Return JSON: {"scores":[{"term":"<exact term>","relevance":0.0,"concreteness":0.0}, ...]}`,
  ].filter(Boolean).join("\n\n");
  return callModelJson({ system: ROLES.model_1, prompt }, (v) => validateScores(v, input.record));
}

/** model_1 select (process 1): r1 + r2 + r3 + r4 → r5 subject + r6 metaphor source. */
export async function model1SelectPair(input: { instruction: string; record: TermRecord; scores: TermScores }): Promise<{ subject: TermSelection; metaphor: TermSelection }> {
  const rows = input.record.terms
    .map((t) => `- ${t.term}: relevance ${input.scores.relevance[t.term]?.toFixed(2)}, concreteness ${input.scores.concreteness[t.term]?.toFixed(2)}`)
    .join("\n");
  const prompt = [
    `Instruction:\n"""${input.instruction}"""`,
    `Scored candidate terms:\n${rows}`,
    `Select two groups of 1–3 terms each, only from the list above:`,
    `1. "subject": the terms that name what the visual is about (high relevance).`,
    `2. "metaphor": concrete, drawable terms (high concreteness) that could serve as a visual metaphor or source domain for the subject. Must not overlap with subject.`,
    `Return JSON: {"subject":{"terms":[...],"rationale":"..."},"metaphor":{"terms":[...],"rationale":"..."}}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_1, prompt }, (v) => {
    const o = obj(v);
    const subject = validateSelection(o.subject, input.record, "subject");
    const metaphor = validateSelection(o.metaphor, input.record, "metaphor");
    metaphor.terms = metaphor.terms.filter((t) => !subject.terms.includes(t));
    if (!metaphor.terms.length) throw new Error("metaphor must not overlap subject");
    return { subject, metaphor };
  });
}

/** model_1 select (process 5: r24 + r3_2 + r4_2 + r2_2 → r5_2; process 7: r32 + r33 + r34 → r35). */
export async function model1SelectOne(input: {
  record: TermRecord;
  scores?: TermScores;
  imageDescription?: string;
  profile?: Profile;
  instruction?: string;
}): Promise<TermSelection> {
  const rows = input.record.terms
    .map((t) =>
      input.scores
        ? `- ${t.term}: relevance ${input.scores.relevance[t.term]?.toFixed(2)}, concreteness ${input.scores.concreteness[t.term]?.toFixed(2)}`
        : `- ${t.term} (count ${t.count})`,
    )
    .join("\n");
  const prompt = [
    input.imageDescription ? `Image description:\n"""${input.imageDescription}"""` : "",
    input.profile ? `Profile:\n${JSON.stringify(input.profile, null, 2)}` : "",
    input.instruction ? `Instruction:\n"""${input.instruction}"""` : "",
    `Candidate terms:\n${rows}`,
    `Select the 2–5 terms, only from the list above, that best define the direction for new ideas.`,
    `Return JSON: {"terms":[...],"rationale":"..."}`,
  ].filter(Boolean).join("\n\n");
  return callModelJson({ system: ROLES.model_1, prompt }, (v) => validateSelection(v, input.record));
}

// ---------- model_2 ----------

const ideasValidator = (v: unknown) => strList(obj(v).ideas, "ideas", 3, 8);

/** model_2 generate (process 1: r5 + r6 → r7*; process 7: r32 + r35 → r36*). */
export async function model2GenerateIdeas(input: { subject: TermSelection; metaphor?: TermSelection; profile?: Profile }): Promise<string[]> {
  const prompt = [
    input.profile ? `Profile the ideas are for:\n${JSON.stringify(input.profile, null, 2)}` : "",
    `Subject terms: ${input.subject.terms.join(", ")}${input.subject.rationale ? ` (${input.subject.rationale})` : ""}`,
    input.metaphor ? `Visual metaphor terms: ${input.metaphor.terms.join(", ")}${input.metaphor.rationale ? ` (${input.metaphor.rationale})` : ""}` : "",
    input.metaphor
      ? `Generate 6 distinct one-sentence visual concept ideas that blend the subject with the visual metaphor.`
      : `Generate 6 distinct one-sentence visual concept ideas built around the subject terms${input.profile ? " and fitting the profile" : ""}.`,
    `Each idea must be a single sentence under 30 words, describing something that can be shown in one image.`,
    `Return JSON: {"ideas":["...", ...]}`,
  ].filter(Boolean).join("\n\n");
  return callModelJson({ system: ROLES.model_2, prompt }, ideasValidator);
}

/** model_2 generate (process 5): r22 + r24 + r5_2 → r25* edit ideas for the image. */
export async function model2GenerateEditIdeas(input: { image: string; imageDescription: string; selection: TermSelection }): Promise<string[]> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Image description:\n"""${input.imageDescription}"""`,
    `Direction terms: ${input.selection.terms.join(", ")}${input.selection.rationale ? ` (${input.selection.rationale})` : ""}`,
    `Generate 6 distinct one-sentence ideas for how to modify this image in the given direction. Each idea is one concrete visual change that can be achieved by drawing over or around the image (overlays, added objects, colour treatments, frames).`,
    `Return JSON: {"ideas":["...", ...]}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_2, prompt, readFiles: vc.readFiles }, ideasValidator);
}

/** model_2 expand (process 2): r8 → r9 developed concept. */
export async function model2Expand(input: { idea: string }): Promise<string> {
  const prompt = `Idea:\n"""${input.idea}"""\n\nDevelop this idea into a concept paragraph of 80–130 words: the message, why the metaphor works, the feeling it should evoke.\n\nReturn JSON: {"concept":"..."}`;
  return callModelJson({ system: ROLES.model_2, prompt }, (v) => str(obj(v).concept, "concept", 20));
}

// ---------- model_3 ----------

/** model_3 expand (process 2): r9 → r10 visual scene description. */
export async function model3ExpandScene(input: { concept: string }): Promise<string> {
  const prompt = `Concept:\n"""${input.concept}"""\n\nWrite a concrete visual scene description (100–160 words) that an illustrator could draw: main subject, supporting objects, composition and framing, background, colour palette, lighting, style.\n\nReturn JSON: {"scene":"..."}`;
  return callModelJson({ system: ROLES.model_3, prompt }, (v) => str(obj(v).scene, "scene", 20));
}

/** model_3 expand (process 3: r14 + r16 → r17; process 5: r22 + r26 → r27). */
export async function model3ExpandEdit(input: { image: string; request: string }): Promise<string> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Requested change:\n"""${input.request}"""`,
    `Elaborate this into a clear edit description (40–90 words): what exactly changes, where in the image, what it should look like afterwards, and what must stay the same.`,
    `Return JSON: {"edit":"..."}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_3, prompt, readFiles: vc.readFiles }, (v) => str(obj(v).edit, "edit", 10));
}

/** model_3 generate (process 4): r14 + r15 + r20 → r21* post copy. */
export async function model3GenerateCopy(input: { image: string; caption: string; request: string }): Promise<string[]> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Description of the image:\n"""${input.caption}"""`,
    `Copy request:\n"""${input.request}"""`,
    `Write 4 distinct text options that accompany this image and satisfy the request.`,
    `Return JSON: {"texts":["...", ...]}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_3, prompt, readFiles: vc.readFiles }, (v) => strList(obj(v).texts, "texts", 2, 8));
}

/** model_3 expand (process 7): r32 + r37 → r38 expanded concept. */
export async function model3ExpandConcept(input: { profile: Profile; idea: string }): Promise<string> {
  const prompt = [
    `Profile:\n${JSON.stringify(input.profile, null, 2)}`,
    `Chosen idea:\n"""${input.idea}"""`,
    `Expand the idea into a full concept brief for this profile (150–250 words): headline, visual description, key message, tone, and how it reflects the profile's values. Plain text with short labelled paragraphs.`,
    `Return JSON: {"concept":"..."}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_3, prompt }, (v) => str(obj(v).concept, "concept", 40));
}

// ---------- model_4 ----------

/** model_4 translate (process 2): r10 + r11 → r12 image prompt + r13 negative prompt. */
export async function model4TranslatePrompts(input: { scene: string; styleNotes: string }): Promise<ImagePrompts> {
  const prompt = [
    `Scene description:\n"""${input.scene}"""`,
    `User's style and direction notes:\n"""${input.styleNotes || "(none)"}"""`,
    `Translate these into (a) a precise positive image prompt (comma-separated phrases, subject first, then composition, style, palette, lighting) and (b) a negative prompt listing what to avoid. Respect the user's notes over the scene where they conflict.`,
    `Return JSON: {"imagePrompt":"...","negativePrompt":"..."}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_4, prompt }, (v) => {
    const o = obj(v);
    return { imagePrompt: str(o.imagePrompt, "imagePrompt", 10), negativePrompt: typeof o.negativePrompt === "string" ? o.negativePrompt : "" };
  });
}

/** model_4 select (process 3: r14 + r17 → r18; process 5: r22 + r27 → r28). */
export async function model4SelectEditType(input: { image: string; edit: string }): Promise<EditType> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Edit description:\n"""${input.edit}"""`,
    `Classify the edit as exactly one of: ${EDIT_TYPES.join(", ")}.`,
    `Return JSON: {"editType":"..."}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_4, prompt, readFiles: vc.readFiles }, validateEditType);
}

/** model_4 translate (process 3: r14 + r17 + r18 → r19; process 5: r22 + r27 + r28 → r29). */
export async function model4TranslateEdit(input: { image: string; edit: string; editType: EditType }): Promise<string> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Edit description:\n"""${input.edit}"""`,
    `Edit type: ${input.editType}`,
    `Translate this into one precise instruction for an SVG image editor (1–3 sentences): name the element(s) to target by what they depict and where they are, the exact change (colours as hex, positions in the viewBox coordinate space), and what must be preserved.`,
    `Return JSON: {"instruction":"..."}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_4, prompt, readFiles: vc.readFiles }, (v) => str(obj(v).instruction, "instruction", 10));
}

// ---------- model_5 ----------

/** model_5 extract (process 6): r31 → r32 profile record. */
export async function model5ExtractProfile(input: { document: string }): Promise<Profile> {
  const prompt = [
    `Source document:\n"""${input.document}"""`,
    `Extract a profile of the brand, organisation, product or person the document is about.`,
    `Return JSON: {"name":"...","summary":"1–2 sentences","audience":"...","values":["..."],"tone":"...","keywords":["5–12 key terms"],"palette":["#hex colours if stated or strongly implied, else []"]}`,
  ].join("\n\n");
  return callModelJson({ system: ROLES.model_5, prompt }, validateProfile);
}

// ---------- model_6 ----------

/** model_6 generate (process 2): r12 + r13 → r14 image (SVG). */
export async function model6GenerateImage(input: ImagePrompts): Promise<string> {
  const prompt = [
    `Image prompt:\n"""${input.imagePrompt}"""`,
    `Negative prompt (avoid all of this):\n"""${input.negativePrompt || "(none)"}"""`,
    `Draw this as one complete SVG document with viewBox="0 0 512 512". Use rich but clean vector shapes, give every major element an id describing what it is (e.g. id="sun"), and no text unless the prompt asks for it. Output only the SVG markup.`,
  ].join("\n\n");
  return svgCall(ROLES.model_6, prompt);
}

// ---------- model_7 ----------

/** model_7 modify (process 3: r14 + r18 + r19 → r14; process 5: r22 + r28 + r29 → r30). */
export async function model7Modify(input: { image: string; editType: EditType; instruction: string }): Promise<string> {
  const vc = visualContext(input.image);
  const prompt = [
    vc.text,
    `Edit type: ${input.editType}`,
    `Edit instruction:\n"""${input.instruction}"""`,
    `Apply this edit and output the complete edited SVG document only. Keep the viewBox. Keep every element not affected by the edit.` +
      (vc.data ? ` Keep <image id="base"> exactly as is, with href="BASE_IMAGE_DATA"; express the edit with elements layered over it, filters, or masks.` : ""),
  ].join("\n\n");
  const out = await svgCall(ROLES.model_7, prompt, vc.readFiles);
  const restored = restoreBase(out, vc.data);
  if (vc.data && !restored.includes(vc.data)) throw new Error("edited image lost its base layer");
  return restored;
}

// ---------- model_8 ----------

/** model_8 translate (process 2: r14 → r15; process 5: r22 → r24). */
export async function model8Describe(input: { image: string }): Promise<string> {
  const vc = visualContext(input.image);
  const prompt = `${vc.text}\n\nDescribe what this image depicts in 2–4 sentences, as a viewer would see it.\n\nReturn JSON: {"description":"..."}`;
  return callModelJson({ system: ROLES.model_8, prompt, readFiles: vc.readFiles }, (v) => str(obj(v).description, "description", 10));
}

async function svgCall(system: string, prompt: string, readFiles?: string[]): Promise<string> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ system, prompt: attempt ? `${prompt}\n\nPrevious output was invalid (${lastErr}). Output one complete <svg>…</svg> document only.` : prompt, readFiles, timeoutMs: 600_000 });
    try {
      return sanitizeSvg(text);
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`invalid SVG output: ${lastErr}`);
}
