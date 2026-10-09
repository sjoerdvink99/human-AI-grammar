// [model …] steps from design.json. One prompt per operation, built only from the
// representations in the state that precedes the step.
import { callModel } from "./llm";
import { FRAMINGS, isFraming } from "../shared/types";
import type {
  Framing,
  ImagePrompt,
  MatchedSpan,
  NewsInformation,
  Premise,
  PremiseElementKind,
  ShotDescription,
  VisualDetails,
} from "../shared/types";
import { locateSpans, sanitizeSvg } from "../shared/tools";

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const nonEmpty = (v: unknown, name: string) => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`Model output missing "${name}"`);
};

// ---------------------------------------------------------------- P1.1 [model_1 extract]~
const NEWS_SCHEMA = obj({
  headline: str,
  summary: str,
  who: str,
  what: str,
  when: str,
  where: str,
  why: str,
  how: str,
  key_facts: strArr,
  quotes: { type: "array", items: obj({ speaker: str, quote: str }) },
  stakeholders: strArr,
});

/** article_1 -> news_information_1 */
export async function extractNewsInformation(article: string): Promise<NewsInformation> {
  if (!article.trim()) throw new Error("Article is empty");
  const out = await callModel<NewsInformation>({
    role: "model_1",
    system:
      "You are a news analyst. Extract factual information from a news article. Use only what the article states; write 'not stated' when a field is not covered. Quotes must be verbatim from the article.",
    prompt: `ARTICLE:\n"""\n${article}\n"""\n\nExtract the news information.`,
    schema: NEWS_SCHEMA,
  });
  nonEmpty(out.headline, "headline");
  // enforce: quotes are verbatim in the article
  out.quotes = (out.quotes ?? []).filter((q) => q.quote && article.includes(q.quote.trim().slice(0, 40)));
  return out;
}

// ---------------------------------------------------------------- P1.3 [model_1 generate]~
const PREMISE_SCHEMA = obj({
  title: str,
  logline: str,
  angle: str,
  target_audience: str,
  tone: str,
  duration_seconds: { type: "number" },
  key_messages: strArr,
  characters: { type: "array", items: obj({ name: str, role: str, description: str }) },
  setting: str,
});

/** article_1 + framing_1 -> premise_1 */
export async function generatePremise(article: string, framing: Framing): Promise<Premise> {
  if (!isFraming(framing)) throw new Error("Unknown framing");
  const f = FRAMINGS.find((x) => x.id === framing)!;
  const out = await callModel<Omit<Premise, "framing">>({
    role: "model_1",
    system:
      "You are a producer of short narrative news videos (60–120 seconds). You turn a news article into a premise for a short video that dramatizes or illustrates the story while staying faithful to the facts. Characters must be real people or roles from the article (e.g. 'a local nurse'); never invent facts.",
    prompt: `ARTICLE:\n"""\n${article}\n"""\n\nFRAMING: ${f.label} — ${f.hint}\n\nWrite a premise for the video using this framing. Give 3–5 key messages, 1–4 characters, and one setting.`,
    schema: PREMISE_SCHEMA,
  });
  nonEmpty(out.title, "title");
  return {
    ...out,
    framing,
    duration_seconds: Math.min(300, Math.max(15, Math.round(Number(out.duration_seconds) || 90))),
  };
}

// ---------------------------------------------------------------- P1.6 [model_1 generate]~
/** premise_2 + script_prompt_1 -> script_1 */
export async function generateScript(scriptPrompt: string): Promise<string> {
  const out = await callModel<{ script: string }>({
    role: "model_1",
    system:
      "You are a scriptwriter for short narrative news videos. Write in a plain screenplay format: scene headings in capitals starting with 'SCENE', short action lines, and dialogue/narration lines as 'NAME: text' (use NARRATOR for voice-over). Stay faithful to the facts given. Do not add commentary before or after the script.",
    prompt: scriptPrompt,
    schema: obj({ script: str }),
  });
  nonEmpty(out.script, "script");
  return out.script.trim();
}

// ---------------------------------------------------------------- P1.7 / P1.10 [model_2 match]
const KINDS: PremiseElementKind[] = ["key_message", "character", "setting", "angle"];
const MATCH_SCHEMA = obj({
  spans: {
    type: "array",
    items: obj({ text: str, element_kind: { type: "string", enum: KINDS }, element: str }),
  },
});

/** premise_2 + script -> matched_spans* */
export async function matchSpans(premise: Premise, script: string): Promise<MatchedSpan[]> {
  const elements = [
    ...premise.key_messages.map((m) => `key_message: ${m}`),
    ...premise.characters.map((c) => `character: ${c.name}`),
    `setting: ${premise.setting}`,
    `angle: ${premise.angle}`,
  ].join("\n");
  const out = await callModel<{ spans: { text: string; element_kind: PremiseElementKind; element: string }[] }>({
    role: "model_2",
    system:
      "You align a video script with the premise it was written from. For each premise element, find the passages of the script that realize it. Each span's text MUST be copied exactly, character for character, from the script (a phrase or a sentence, not a whole scene). 'element' must be copied exactly from the premise element list (the part after the colon). Spans must not overlap.",
    prompt: `PREMISE ELEMENTS:\n${elements}\n\nSCRIPT:\n"""\n${script}\n"""`,
    schema: MATCH_SCHEMA,
  });
  // validation: spans must be exact substrings and refer to an existing premise element
  const valid = new Set([
    ...premise.key_messages.map((m) => `key_message|${m}`),
    ...premise.characters.map((c) => `character|${c.name}`),
    `setting|${premise.setting}`,
    `angle|${premise.angle}`,
  ]);
  const raw = (out.spans ?? []).filter((s) => valid.has(`${s.element_kind}|${s.element}`));
  return locateSpans(script, raw);
}

// ---------------------------------------------------------------- P2.1 [model_1 generate]~
const VISUAL_SCHEMA = obj({
  style: str,
  color_palette: strArr,
  characters: { type: "array", items: obj({ name: str, appearance: str, clothing: str }) },
  backgrounds: { type: "array", items: obj({ name: str, description: str, lighting: str }) },
});

/** premise_2 + script_2 -> visual_details_1 */
export async function generateVisualDetails(premise: Premise, script: string): Promise<VisualDetails> {
  const out = await callModel<VisualDetails>({
    role: "model_1",
    system:
      "You are an art director for short illustrated news videos. Define a consistent visual look: one illustration style, a palette of 4–6 hex colours, a visual description for every character who appears in the script, and one background per distinct location in the script. Descriptions must be concrete and drawable.",
    prompt: `PREMISE:\n${JSON.stringify(premise, null, 2)}\n\nSCRIPT:\n"""\n${script}\n"""`,
    schema: VISUAL_SCHEMA,
  });
  out.color_palette = (out.color_palette ?? []).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c.trim()));
  if (!out.characters?.length && !out.backgrounds?.length) throw new Error("No characters or backgrounds returned");
  return out;
}

// ---------------------------------------------------------------- P2.3 / P2.6 / P3.3 [model_3 generate]~
/** image_prompt -> image (SVG, since no image-generation API is available) */
export async function generateImage(p: ImagePrompt): Promise<string> {
  const size = p.kind === "character" ? 'viewBox="0 0 400 600"' : 'viewBox="0 0 960 540"';
  const refs = (p.references ?? [])
    .map((r) => `REFERENCE (${r.name}):\n${r.svg.slice(0, 12000)}`)
    .join("\n\n");
  const out = await callModel<string>({
    role: "model_3",
    system: `You are an illustrator who draws with SVG. Reply with exactly one self-contained <svg> element (${size}, xmlns set), no prose, no markdown fences. Use only basic shapes, paths, gradients and text-free imagery; no scripts, no external images, no fonts. Keep it under 12 KB.`,
    prompt: `${p.prompt}${refs ? `\n\n${refs}` : ""}`,
    timeoutMs: 300_000,
  });
  const svg = sanitizeSvg(out);
  if (!svg) throw new Error("Model did not return a valid SVG");
  return svg;
}

// ---------------------------------------------------------------- P3.1 [model_1 generate]~
const SHOTS_SCHEMA = obj({
  shots: {
    type: "array",
    items: obj({
      shot_number: { type: "number" },
      background: str,
      characters: strArr,
      camera: str,
      action: str,
      narration: str,
      duration_seconds: { type: "number" },
    }),
  },
});

/** script_2 + visual_details_2 + character_images_2* + background_images_2* -> shot_descriptions_1* */
export async function generateShots(
  script: string,
  vd: VisualDetails,
  characterImageNames: string[],
  backgroundImageNames: string[],
): Promise<ShotDescription[]> {
  const out = await callModel<{ shots: ShotDescription[] }>({
    role: "model_1",
    system:
      "You are a storyboard artist. Break a script into 6–14 shots. Each shot uses exactly one of the available backgrounds (copy its name exactly) and zero or more of the available characters (copy names exactly). camera is a shot type such as 'wide shot', 'medium shot', 'close-up', 'over-the-shoulder'. narration is the spoken line(s) heard during the shot, copied from the script.",
    prompt: `VISUAL DETAILS:\n${JSON.stringify(vd, null, 2)}\n\nAVAILABLE CHARACTER IMAGES: ${characterImageNames.join(", ") || "(none)"}\nAVAILABLE BACKGROUND IMAGES: ${backgroundImageNames.join(", ") || "(none)"}\n\nSCRIPT:\n"""\n${script}\n"""`,
    schema: SHOTS_SCHEMA,
  });
  const bgNames = new Set(vd.backgrounds.map((b) => b.name.toLowerCase()));
  const chNames = new Set(vd.characters.map((c) => c.name.toLowerCase()));
  const shots = (out.shots ?? []).map((s, i) => ({
    ...s,
    shot_number: i + 1,
    // enforce references to existing visual details
    background: bgNames.has(s.background?.toLowerCase()) ? s.background : vd.backgrounds[0]?.name ?? s.background,
    characters: (s.characters ?? []).filter((c) => chNames.has(c.toLowerCase())),
    duration_seconds: Math.max(1, Math.round(Number(s.duration_seconds) || 5)),
  }));
  if (!shots.length) throw new Error("No shots returned");
  return shots;
}
