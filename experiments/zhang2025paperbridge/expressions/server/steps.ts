// Model steps of the design. One prompt per operation, built only from the preceding state.
import { callModelJson } from "./llm.ts";
import {
  FRAMEWORKS,
  PERSPECTIVE_FIELDS,
  RATIONALE_STRATEGIES,
  SLIDE_KINDS,
  type Framework,
  type LockedFields,
  type Paper,
  type PaperGrouping,
  type PaperTopics,
  type Perspective,
  type RationaleStrategy,
  type SlideKind,
} from "../shared/types.ts";

const paperLine = (p: Paper) =>
  `[${p.id}] ${p.title} (${p.venue || "n/a"}${p.year ? ", " + p.year : ""}; ${p.citations} citations)${
    p.abstract ? `\n    Abstract: ${p.abstract.slice(0, 600)}` : ""
  }`;

const PERSPECTIVE_SCHEMA = `{
  "title": string,              // 3-10 words, the name of the research agenda
  "oneLiner": string,           // one sentence (<= 30 words) stating the perspective
  "narrative": string,          // 120-220 words, first person plural, connecting the work
  "themes": [ { "name": string, "description": string (1-2 sentences), "paperIds": string[] } ],  // 2-4 themes
  "futureDirections": string[]  // 2-4 short items
}`;

// ---------- validation ----------

function str(x: unknown, field: string, max = 4000): string {
  if (typeof x !== "string" || !x.trim()) throw new Error(`${field} must be a non-empty string`);
  return x.trim().slice(0, max);
}

/** Validate a perspective and enforce that it only cites allowed papers. */
export function validatePerspective(x: unknown, allowedIds: Set<string>): Perspective {
  if (!x || typeof x !== "object") throw new Error("perspective must be an object");
  const o = x as Record<string, unknown>;
  if (!Array.isArray(o.themes) || o.themes.length === 0) throw new Error("themes must be a non-empty array");
  if (!Array.isArray(o.futureDirections)) throw new Error("futureDirections must be an array");
  return {
    title: str(o.title, "title", 160),
    oneLiner: str(o.oneLiner, "oneLiner", 400),
    narrative: str(o.narrative, "narrative"),
    themes: o.themes.slice(0, 6).map((t: any, i: number) => ({
      name: str(t?.name, `themes[${i}].name`, 120),
      description: str(t?.description, `themes[${i}].description`, 800),
      paperIds: Array.isArray(t?.paperIds)
        ? [...new Set<string>(t.paperIds.map(String))].filter((id) => allowedIds.has(id))
        : [],
    })),
    futureDirections: o.futureDirections.map((f, i) => str(f, `futureDirections[${i}]`, 300)).slice(0, 6),
  };
}

// ---------- process 1: model_1 assign ----------

export async function assignTopics(papers: Paper[], intent: string): Promise<PaperTopics> {
  const ids = new Set(papers.map((p) => p.id));
  const prompt = `A researcher's publications are listed below. Their intent: "${intent}".

Propose 4-8 concise research topics (2-4 words each) that together cover this body of work, then assign every paper 1-3 of those topics.

Papers:
${papers.map(paperLine).join("\n")}

Return JSON: { "topics": string[], "assignments": { "<paperId>": string[] } } covering every paper id.`;
  return callModelJson("model_1", prompt, (x) => {
    const o = x as any;
    if (!Array.isArray(o?.topics) || !o.topics.length) throw new Error("topics missing");
    const topics: string[] = [...new Set<string>(o.topics.map((t: unknown) => str(t, "topic", 60)))];
    const topicSet = new Set(topics);
    const assignments: Record<string, string[]> = {};
    for (const id of ids) {
      const a = o.assignments?.[id];
      assignments[id] = Array.isArray(a) ? a.map(String).filter((t: string) => topicSet.has(t)) : [];
    }
    const missing = [...ids].filter((id) => assignments[id].length === 0).length;
    if (missing > papers.length / 2) throw new Error(`${missing} papers have no valid topic`);
    return { topics, assignments };
  });
}

// ---------- process 2: model_1 generate (top-down candidates) ----------

export async function generateCandidates(
  selectedPapers: Paper[],
  intent: string,
  framework: Framework,
  count = 8,
): Promise<Perspective[]> {
  const ids = new Set(selectedPapers.map((p) => p.id));
  const prompt = `Help a researcher articulate a top-down research perspective: an overarching story that frames their selected papers.

Intent (what the perspective is for): "${intent}"
Framework to use: ${FRAMEWORKS[framework]}

Selected papers:
${selectedPapers.map(paperLine).join("\n")}

Write ${count} DIFFERENT candidate perspectives following the framework. Make them genuinely distinct (different central claims, different angles, different groupings of papers). Only cite paper ids from the list.

Return JSON: { "candidates": [ ${PERSPECTIVE_SCHEMA} ] }`;
  return callModelJson("model_1", prompt, (x) => {
    const arr = (x as any)?.candidates;
    if (!Array.isArray(arr) || arr.length < 3) throw new Error("need at least 3 candidates");
    return arr.map((c: unknown) => validatePerspective(c, ids));
  });
}

// ---------- process 2: model_2 translate (embeddings) ----------

/**
 * The CLI provider has no embedding endpoint, so model_2 embeds each text onto fixed,
 * named semantic axes. Swap this function for a real embedding API without touching callers.
 */
export const EMBEDDING_AXES = [
  "human-centered / user studies",
  "systems / tool building",
  "theory / formal models",
  "machine learning methods",
  "data visualization",
  "natural language",
  "collaboration / social",
  "education / learning",
  "trust / ethics / fairness",
  "evaluation / benchmarks",
  "creativity / generative",
  "domain application",
  "long-term vision / bold claims",
  "incremental / practical",
  "problem-focused framing",
  "method-focused framing",
  "temporal / evolution framing",
  "impact / societal framing",
  "interdisciplinary breadth",
  "technical depth",
] as const;

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const prompt = `Embed each text below as a vector of ${EMBEDDING_AXES.length} numbers in [0,1], one per axis, in this exact axis order:
${EMBEDDING_AXES.map((a, i) => `${i}. ${a}`).join("\n")}

Texts:
${texts.map((t, i) => `<<${i}>> ${t}`).join("\n\n")}

Return JSON: { "vectors": number[][] } with exactly ${texts.length} vectors of length ${EMBEDDING_AXES.length}.`;
  return callModelJson("model_2", prompt, (x) => {
    const v = (x as any)?.vectors;
    if (!Array.isArray(v) || v.length !== texts.length) throw new Error(`expected ${texts.length} vectors`);
    return v.map((row: unknown, i: number) => {
      if (!Array.isArray(row) || row.length !== EMBEDDING_AXES.length) throw new Error(`vector ${i} has wrong length`);
      return row.map((n) => {
        const f = Number(n);
        if (!Number.isFinite(f)) throw new Error(`vector ${i} has non-numeric values`);
        return Math.min(1, Math.max(0, f));
      });
    });
  });
}

// ---------- processes 3 & 5: model_1 modify (refine with locked fields) ----------

export async function refinePerspective(perspective: Perspective, locked: LockedFields, kind: string): Promise<Perspective> {
  const ids = new Set(perspective.themes.flatMap((t) => t.paperIds));
  const lockedList = PERSPECTIVE_FIELDS.filter((f) => locked[f]);
  const free = PERSPECTIVE_FIELDS.filter((f) => !locked[f]);
  if (!free.length) throw new Error("All fields are locked; unlock at least one field to refine.");
  const prompt = `Here is a ${kind} research perspective that the researcher has edited:

${JSON.stringify(perspective, null, 2)}

LOCKED fields (the researcher's wording; copy them unchanged): ${lockedList.join(", ") || "none"}
Fields to REWRITE: ${free.join(", ")}

Rewrite the unlocked fields so the whole perspective is coherent with the locked ones and sharper overall. Respect the researcher's edits; don't revert them. Theme paperIds may only use ids already present: ${[...ids].join(", ")}.

Return the complete perspective as JSON: ${PERSPECTIVE_SCHEMA}`;
  const out = await callModelJson("model_1", prompt, (x) => validatePerspective(x, ids));
  // Enforce the lock where the representation is produced, not only in the prompt.
  for (const f of lockedList) (out as any)[f] = structuredClone(perspective[f]);
  return out;
}

// ---------- process 4: model_1 generate (bottom-up from grouping) ----------

export async function generateBottomUp(
  selectedPapers: Paper[],
  intent: string,
  framework: Framework,
  grouping: PaperGrouping,
): Promise<Perspective> {
  const ids = new Set(selectedPapers.map((p) => p.id));
  const byId = new Map(selectedPapers.map((p) => [p.id, p]));
  const groups = grouping.groups
    .map((g) => ({ name: g.name, paperIds: g.paperIds.filter((id) => ids.has(id)) }))
    .filter((g) => g.paperIds.length);
  if (!groups.length) throw new Error("Assign at least one paper to a group.");
  const prompt = `Help a researcher articulate a bottom-up research perspective, built from the way THEY grouped their own papers.

Intent: "${intent}"
Framework to use: ${FRAMEWORKS[framework]}

Groups (made by the researcher):
${groups
  .map((g, i) => `Group ${i + 1}: "${g.name}"\n${g.paperIds.map((id) => "  " + paperLine(byId.get(id)!)).join("\n")}`)
  .join("\n")}

Write one perspective whose themes correspond one-to-one, in order, to the researcher's groups (you may improve the theme names). The narrative should explain what connects the groups.

Return JSON: ${PERSPECTIVE_SCHEMA}`;
  const out = await callModelJson("model_1", prompt, (x) => {
    const p = validatePerspective(x, ids);
    if (p.themes.length < groups.length) throw new Error(`need ${groups.length} themes, one per group`);
    return p;
  });
  // The researcher's grouping decides which papers belong to which theme.
  out.themes = groups.map((g, i) => ({ ...out.themes[i], paperIds: g.paperIds }));
  return out;
}

// ---------- processes 6 & 7: model_3 generate (illustration) ----------

export function sanitizeSvg(svg: string): string {
  const m = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("no <svg> element in output");
  const clean = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (clean.length > 60_000) throw new Error("illustration too large");
  return clean;
}

export async function generateIllustration(perspective: Perspective, slideKind: SlideKind): Promise<string> {
  const prompt = `Draw an illustration for a presentation slide of this kind: ${SLIDE_KINDS[slideKind]}.

Research perspective:
Title: ${perspective.title}
One-liner: ${perspective.oneLiner}
Themes: ${perspective.themes.map((t) => `${t.name} — ${t.description}`).join("; ")}
Future directions: ${perspective.futureDirections.join("; ")}

Requirements: a single standalone SVG with viewBox="0 0 520 520", flat minimal style, a cohesive palette of 3-5 colours, abstract/iconic shapes that visually express the ${slideKind === "themes" ? "themes and how they relate" : slideKind === "future" ? "trajectory toward the future directions" : "core idea"}. At most 6 short text labels (<= 3 words each). No scripts, no external images, no foreignObject.

Return JSON: { "svg": "<svg ...>...</svg>" }`;
  return callModelJson("model_3", prompt, (x) => sanitizeSvg(str((x as any)?.svg, "svg", 80_000)));
}

// ---------- process 8: model_1 generate (rationale) ----------

export async function generateRationale(perspective: Perspective, strategy: RationaleStrategy): Promise<string> {
  const prompt = `Here is a bottom-up research perspective:

${JSON.stringify(perspective, null, 2)}

Write the rationale that connects its themes, using this strategy: ${RATIONALE_STRATEGIES[strategy]}.
It will be shown on a single slide, so write 3-5 short sentences (<= 90 words total), first person plural, no bullet characters.

Return JSON: { "rationale": string }`;
  return callModelJson("model_1", prompt, (x) => {
    const r = str((x as any)?.rationale, "rationale", 1200);
    if (r.split(/\s+/).length > 140) throw new Error("rationale too long");
    return r;
  });
}
