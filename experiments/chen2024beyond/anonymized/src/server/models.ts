// Model operations. One prompt per operation; each is built only from the design's preceding state.
// model_1 = analyst/writer role; model_2 = illustrator role (separate system prompt and optional model).
import type { AnalysisSpec, DatasetInfo, Illustration, IllustrationPrompt, InsightText, R4Prompt, Storyboard } from "../shared/types";
import { AGGS, FILTER_OPS } from "../shared/types";
import { callModel, callModelJson } from "./llm";

const SPEC_FORMAT = `Each analysis is a JSON object:
{"id": string, "title": string (a short headline-style hook, in the tone/style requested), "rationale": string,
 "filters": [{"column": string, "op": one of ${FILTER_OPS.map((o) => `"${o}"`).join(" ")}, "value": string|number}],
 "groupBy": string|null, "agg": one of ${AGGS.map((a) => `"${a}"`).join(" ")},
 "metricColumn": string|null (a numeric column; null only when agg is "count"),
 "sort": "asc"|"desc", "limit": integer 1-12}`;

const ANALYST_SYSTEM = `You are model_1, a careful data analyst and writer. You reply with ONLY JSON, no prose, no code fences.`;

function asSpecs(x: unknown): AnalysisSpec[] {
  const arr = Array.isArray(x) ? x : (x as { analyses?: unknown })?.analyses;
  if (!Array.isArray(arr) || arr.length === 0) throw new Error("expected a non-empty JSON array of analyses");
  return arr.map((s: any, i: number) => {
    if (typeof s !== "object" || !s) throw new Error(`analysis ${i} is not an object`);
    if (!AGGS.includes(s.agg)) throw new Error(`analysis ${i}: agg must be one of ${AGGS.join(", ")}`);
    if (s.agg !== "count" && typeof s.metricColumn !== "string") throw new Error(`analysis ${i}: metricColumn required`);
    const filters = Array.isArray(s.filters) ? s.filters : [];
    for (const f of filters) if (!FILTER_OPS.includes(f?.op)) throw new Error(`analysis ${i}: bad filter op ${f?.op}`);
    return {
      id: String(s.id ?? `a${i + 1}`),
      title: String(s.title ?? `Analysis ${i + 1}`),
      rationale: String(s.rationale ?? ""),
      filters: filters.map((f: any) => ({ column: String(f.column), op: f.op, value: f.value })),
      groupBy: s.groupBy ? String(s.groupBy) : null,
      agg: s.agg,
      metricColumn: s.agg === "count" ? null : String(s.metricColumn),
      sort: s.sort === "asc" ? "asc" : "desc",
      limit: Math.max(1, Math.min(12, Number(s.limit) || 8)),
    } satisfies AnalysisSpec;
  });
}

const uniqueIds = (specs: AnalysisSpec[]) => {
  const seen = new Set<string>();
  return specs.map((s, i) => {
    let id = s.id.replace(/[^\w-]/g, "") || `a${i + 1}`;
    while (seen.has(id)) id += "x";
    seen.add(id);
    return { ...s, id };
  });
};

/** P1 [model_1 generate]~ r4 → r5_1 */
export async function generateSpecs(r4: R4Prompt): Promise<AnalysisSpec[]> {
  const prompt = `${r4}\n\n${SPEC_FORMAT}\n\nReply with a JSON array of analyses.`;
  return uniqueIds(await callModelJson({ role: "model_1", system: ANALYST_SYSTEM, prompt }, asSpecs));
}

/** P1 [model_1 modify]~ r5_1 → r5_2: repair each spec against the dataset schema (tool-detected problems included). */
export async function repairSpecs(r5: AnalysisSpec[], ds: DatasetInfo, problems: Record<string, string>): Promise<AnalysisSpec[]> {
  const schema = ds.columns.map((c) => `${c.name} (${c.type}; e.g. ${c.examples.slice(0, 4).join(", ")})`).join("\n");
  const issues = Object.entries(problems).map(([id, p]) => `- ${id}: ${p}`).join("\n") || "- none detected automatically";
  const prompt = `Repair these analyses so every one is executable on the dataset below. Use exact column names and
values that actually occur. Keep the intent, ids and titles of analyses that are already valid.

COLUMNS:\n${schema}\n\nPROBLEMS FOUND BY THE VALIDATOR:\n${issues}\n\nANALYSES:\n${JSON.stringify(r5, null, 1)}\n\n${SPEC_FORMAT}\n\nReply with the full JSON array.`;
  return uniqueIds(await callModelJson({ role: "model_1", system: ANALYST_SYSTEM, prompt }, asSpecs));
}

/** P1 [model_1 modify]~ r5_2 → r5_3: sharpen and diversify the set. */
export async function refineSpecs(r5: AnalysisSpec[]): Promise<AnalysisSpec[]> {
  const prompt = `Improve this set of analyses. Make them diverse (no two should answer the same comparison), and
prefer comparisons likely to reveal a clear contrast. Replace near-duplicates. Do not invent new column names or values;
only reuse columns and values that appear in the set. Keep the same number of analyses and keep titles punchy.

ANALYSES:\n${JSON.stringify(r5, null, 1)}\n\n${SPEC_FORMAT}\n\nReply with the full JSON array.`;
  return uniqueIds(await callModelJson({ role: "model_1", system: ANALYST_SYSTEM, prompt }, asSpecs));
}

/** P1 [model_1 modify]~ r7_1 → r7_2: polish templated sentences into insights. */
export async function polishInsights(r7: InsightText[]): Promise<InsightText[]> {
  const prompt = `Rewrite each factual draft below as one or two polished insight sentences for readers.
Keep every number accurate (round sensibly), keep the voice of the headline before the colon, drop raw "n=" counts,
and never claim causation. Skip nothing; if a draft says "no result", rewrite it as a brief honest note.

DRAFTS:\n${r7.map((t) => `[${t.id}] ${t.text}`).join("\n")}

Reply with a JSON array: [{"id": string, "text": string}] with the same ids.`;
  const ids = new Set(r7.map((t) => t.id));
  return callModelJson({ role: "model_1", system: ANALYST_SYSTEM, prompt }, (x) => {
    if (!Array.isArray(x)) throw new Error("expected an array");
    const out = x.map((o: any) => ({ id: String(o?.id), text: String(o?.text ?? "").trim() }));
    for (const o of out) if (!ids.has(o.id) || !o.text) throw new Error(`unknown id or empty text: ${o.id}`);
    for (const id of ids) if (!out.some((o) => o.id === id)) throw new Error(`missing id ${id}`);
    return out;
  });
}

/** P3 [model_1 generate]~ r11_2 → r12 + r13_1 */
export async function generateStory(r11: string): Promise<{ story: string; storyboard: Storyboard }> {
  const prompt = `Turn this data insight into a short data story and a storyboard for a data comic.

INSIGHT: ${r11}

Reply with JSON:
{"story": string (120-220 words, 3-5 short paragraphs separated by blank lines, accurate to the insight, no invented numbers),
 "storyboard": {"title": string, "style": string (one-sentence visual style for the illustrations),
   "palette": [3-5 hex colors],
   "panels": [{"id": "p1", "caption": string (<= 15 words), "scene": string (what to draw, concrete, 1-2 sentences)}] (3-5 panels)}}`;
  return callModelJson({ role: "model_1", system: ANALYST_SYSTEM, prompt }, (x: any) => {
    if (typeof x?.story !== "string" || !x.story.trim()) throw new Error("story missing");
    const sb = x.storyboard;
    if (!sb || !Array.isArray(sb.panels) || sb.panels.length === 0) throw new Error("storyboard.panels missing");
    const palette = (Array.isArray(sb.palette) ? sb.palette : []).map(String).filter((c: string) => /^#[0-9a-f]{3,8}$/i.test(c));
    return {
      story: x.story.trim(),
      storyboard: {
        title: String(sb.title ?? "Data comic"),
        style: String(sb.style ?? "flat vector illustration"),
        palette: palette.length ? palette : ["#264653", "#2a9d8f", "#e9c46a", "#f4a261"],
        panels: sb.panels.map((p: any, i: number) => ({ id: `p${i + 1}`, caption: String(p.caption ?? ""), scene: String(p.scene ?? "") })),
      },
    };
  });
}

const ILLUSTRATOR_SYSTEM = `You are model_2, an illustrator who draws with SVG. You reply with ONLY one complete
<svg> element (viewBox="0 0 400 300", width="400" height="300"), no prose and no code fences. Use simple flat shapes,
no external images or fonts, no scripts. Keep any text inside the drawing to at most three short words.`;

/** Removes active content from model-written SVG. Throws if no <svg> element. */
export function sanitizeSvg(raw: string): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("no <svg> element in output");
  return m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
}

/** P3 [model_2 generate]~ r15 item → r16 item */
export async function illustrate(p: IllustrationPrompt): Promise<Illustration> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ role: "model_2", system: ILLUSTRATOR_SYSTEM, prompt: p.prompt + (lastErr ? `\n(Previous reply was invalid: ${lastErr})` : "") });
    try {
      return { id: p.id, caption: p.caption, prompt: p.prompt, svg: sanitizeSvg(text) };
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  return { id: p.id, caption: p.caption, prompt: p.prompt, svg: "", error: lastErr };
}
