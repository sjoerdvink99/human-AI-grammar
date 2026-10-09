// model_1 = language model. Processes 1, 2, 3 and the description step of process 8.
import { callModel } from "./provider.ts";
import type { ConceptKind, StyleRecord, Suggestions } from "../shared/types.ts";

const MODEL_1 = process.env.MODEL_1 ?? "sonnet";
const SYSTEM_1 =
  "You assist a news illustrator. You read news articles and propose words and visual ideas " +
  "that could become subjects of an editorial illustration. Answer only with the requested JSON.";

const listSchema = (key: string, n: number) => ({
  type: "object",
  properties: { [key]: { type: "array", items: { type: "string" }, minItems: n, maxItems: n } },
  required: [key],
});

/** Normalise a model-produced list: trim, strip numbering/quotes, dedupe case-insensitively, cap at n. */
export function cleanList(items: unknown, n: number): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== "string") continue;
    const s = raw.replace(/^\s*(\d+[.)]|[-*•])\s*/, "").replace(/^["'“]|["'”]$/g, "").trim();
    if (!s || s.length > 60) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length === n) break;
  }
  return out;
}

/** Process 1: article_1 → keywords_1* (10) + tones_1* (10). */
export async function suggestKeywordsAndTones(article: string): Promise<Suggestions> {
  const schema = {
    type: "object",
    properties: {
      keywords: { type: "array", items: { type: "string" }, minItems: 10, maxItems: 10 },
      tones: { type: "array", items: { type: "string" }, minItems: 10, maxItems: 10 },
    },
    required: ["keywords", "tones"],
  };
  const prompt =
    `Article:\n"""\n${article}\n"""\n\n` +
    "Return exactly 10 keywords and exactly 10 emotional tones for this article.\n" +
    "- keywords: the most important subjects of the article (people roles, places, objects, events, topics), 1–3 words each.\n" +
    "- tones: single emotion or mood words (e.g. 'hopeful', 'anxious') a reader would feel, ordered from most to least fitting.";
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await callModel<Suggestions>({ system: SYSTEM_1, prompt, schema, model: MODEL_1 });
    const keywords = cleanList(data?.keywords, 10);
    const tones = cleanList(data?.tones, 10);
    if (keywords.length === 10 && tones.length === 10) return { keywords, tones };
  }
  throw new Error("model_1 did not return 10 keywords and 10 tones");
}

/** Processes 2 & 3: keyword_1 / tone_1 → keyword_icons_1* / tone_icons_1* (10). */
export async function expandConcept(kind: ConceptKind, term: string): Promise<string[]> {
  const prompt =
    kind === "keyword"
      ? `Keyword: "${term}"\n\nPropose exactly 10 related visual concepts: concrete, depictable objects, symbols or scenes ` +
        "(1–4 words each) that an illustrator could draw to represent this keyword. Avoid abstract words."
      : `Emotional tone: "${term}"\n\nPropose exactly 10 visual concepts: concrete, depictable objects, symbols or scenes ` +
        "(1–4 words each) that could express this emotion in an illustration. Avoid abstract words.";
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await callModel<{ concepts: string[] }>({
      system: SYSTEM_1,
      prompt,
      schema: listSchema("concepts", 10),
      model: MODEL_1,
    });
    const concepts = cleanList(data?.concepts, 10).filter((c) => c.toLowerCase() !== term.toLowerCase());
    if (concepts.length >= 8) return concepts;
  }
  throw new Error("model_1 did not return 10 visual concepts");
}

/** Process 8, tool_1 compose: style_catalog_1* → style_description_prompts_1*. */
export function composeStyleDescriptionPrompts(styles: string[]): string[] {
  return styles.map((s) => `Describe the defining visual characteristics of the artistic style "${s}".`);
}

/** Process 8, model_1 generate: style_description_prompts_1* → style_descriptions_1* (batched). */
export async function describeStyles(styles: string[], prompts: string[]): Promise<StyleRecord[]> {
  const schema = {
    type: "object",
    properties: {
      descriptions: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, description: { type: "string" } },
          required: ["name", "description"],
        },
      },
    },
    required: ["descriptions"],
  };
  const prompt =
    "For each request below, write 2 sentences describing the defining visual characteristics of the style: " +
    "medium/technique, color palette, line and texture, composition, typical subjects and mood. " +
    "Return one entry per request with `name` exactly as given.\n\n" +
    prompts.map((p, i) => `${i + 1}. ${p}`).join("\n");
  const { data } = await callModel<{ descriptions: StyleRecord[] }>({
    system: "You are an art historian and illustration expert. Answer only with the requested JSON.",
    prompt,
    schema,
    model: MODEL_1,
    timeoutMs: 300_000,
  });
  const byName = new Map((data?.descriptions ?? []).map((d) => [d.name.toLowerCase(), d.description]));
  return styles.map((name) => {
    const description = byName.get(name.toLowerCase());
    if (!description) throw new Error(`missing description for style "${name}"`);
    return { name, description: description.trim() };
  });
}
