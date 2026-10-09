// Model operations from design.json. Each builds one prompt from the representations in the state before it.
import { z } from "zod";
import { callModel } from "./model";
import {
  AnalysisRequestSchema, ChartSpecSchema, FocusItemSchema, HighlightSchema, InsightEvaluationSchema,
  type AnalysisRequest, type AnalysisResult, type ChartSpec, type DashboardSpec, type DataProfile,
  type ExtractedViews, type FocusItem, type Row, type SelectionSummary,
} from "../shared/types";
import { colType, rowsToCsv, validateChartSpec } from "../shared/tools";

const j = (x: unknown) => JSON.stringify(x);
const profileText = (p: DataProfile) => j(p);
const dashboardText = (d: DashboardSpec) =>
  j(d.views.map((v) => ({ id: v.id, title: v.spec.title, mark: v.spec.mark, x: v.spec.x, y: v.spec.y, aggregate: v.spec.aggregate })));
const goalText = (g: string) => (g.trim() ? g.trim() : "(no goal given; general exploration)");

const CHART_SHAPE = `{"title": string, "rationale": string, "mark": "bar"|"line"|"point"|"area"|"tick"|"arc", "x": column, "y": quantitative column or null, "aggregate": "count"|"mean"|"sum"|"median"|"none", "color": column or null}`;
const CHART_RULES = `Rules: x, y and color must be exact column names from the profile. y must be quantitative. When y is null, aggregate is "count". "none" is allowed only for point/tick marks with a quantitative x and y. "arc" requires a nominal x.`;

function checkCharts(profile: DataProfile, min: number) {
  return (specs: ChartSpec[]) => {
    const ok = specs.map((s) => validateChartSpec(s, profile)).filter((s): s is ChartSpec => !!s);
    if (ok.length < min) throw new Error(`Only ${ok.length} charts use existing columns; columns are ${profile.columns.map((c) => c.name).join(", ")}`);
    return ok;
  };
}

// ---------------- Process 1: r1 -> [model generate]~ -> r2* ----------------
export function generateSuggestions(r1: DataProfile): Promise<ChartSpec[]> {
  const prompt = `Dataset profile (r1):\n${profileText(r1)}\n\n` +
    `Propose 6 diverse, informative charts for exploring this dataset. Each must reveal something different (distributions, comparisons, relationships, trends).\n` +
    `Return a JSON array of objects: ${CHART_SHAPE}. The rationale explains in one sentence what the chart could reveal.\n${CHART_RULES}`;
  return callModel("p1.generate", prompt, z.array(ChartSpecSchema).min(1), checkCharts(r1, 2));
}

// ---------------- Process 2 ----------------
export interface SelectionContext { r1: DataProfile; r5: string; r8: DashboardSpec; r10: SelectionSummary; r6sample?: Row[] }
const selectionContext = (c: SelectionContext) =>
  `Analysis goal (r5): ${goalText(c.r5)}\n\nDataset profile (r1):\n${profileText(c.r1)}\n\n` +
  `Dashboard views (r8), currently cross-filtered by the selection:\n${dashboardText(c.r8)}\n\n` +
  `Current selection summary (r10): ${c.r10.description}. ${c.r10.count} rows (${Math.round(c.r10.share * 100)}% of the data).\n` +
  `Contrast of the selection with the rest:\n${j(c.r10.contrasts)}\n` +
  (c.r6sample?.length ? `\nSample of the data (r6, CSV):\n${rowsToCsv(c.r6sample, 40)}\n` : "");

/** [model select] -> r11*: choose which analyses to run on the selection. */
export function selectAnalyses(c: SelectionContext): Promise<AnalysisRequest[]> {
  const prompt = selectionContext(c) +
    `\nChoose 3 to 6 statistical analyses that are most likely to explain what is special about the selected rows, given the goal.\n` +
    `Available kinds:\n- "compare_mean": a quantitative column, mean inside vs outside the selection\n- "compare_distribution": a nominal column, category shares inside vs outside\n- "correlation": two quantitative columns (column, column2), correlation inside the selection vs overall\n` +
    `Do not analyse the selected column "${c.r10.selection.field}" itself.\n` +
    `Return a JSON array of {"kind", "column", "column2": string|null, "why": short reason}.`;
  return callModel("p2.select", prompt, z.array(AnalysisRequestSchema).min(1), (reqs) => {
    const ok = reqs.filter((r) => {
      const t = colType(c.r1, r.column);
      if (r.column === c.r10.selection.field) return false;
      if (r.kind === "compare_mean") return t === "quantitative";
      if (r.kind === "compare_distribution") return t === "nominal";
      return t === "quantitative" && !!r.column2 && colType(c.r1, r.column2) === "quantitative";
    });
    if (!ok.length) throw new Error("No request matches a column of the right type.");
    return ok.slice(0, 6);
  });
}

/** [model evaluate]~ -> r13*: judge each r12 result. */
export function evaluateResults(c: SelectionContext, r12: AnalysisResult[]) {
  const prompt = selectionContext(c) +
    `\nAnalysis results (r12), indexed from 0:\n${r12.map((r, i) => `${i}. ${r.summary} stats=${j(r.stats)}`).join("\n")}\n\n` +
    `Evaluate each result as a potential insight about the selection: how interesting, reliable and relevant to the goal it is. ` +
    `Weigh effect size and sample size, not only p-values. Be honest when a result is weak.\n` +
    `Return a JSON array with exactly one object per result: {"resultIndex": number, "score": number between 0 and 1, "headline": one-sentence insight in plain language, "explanation": 1-3 sentences on why it matters or why it is weak}.`;
  return callModel("p2.evaluate", prompt, z.array(InsightEvaluationSchema), (evs) => {
    const seen = new Set<number>();
    const ok = evs
      .filter((e) => e.resultIndex >= 0 && e.resultIndex < r12.length && !seen.has(e.resultIndex) && seen.add(e.resultIndex))
      .map((e) => ({ ...e, score: Math.max(0, Math.min(1, e.score)) }));
    if (ok.length < Math.min(1, r12.length)) throw new Error("No evaluation refers to an existing result index.");
    return ok.sort((a, b) => b.score - a.score);
  });
}

// ---------------- Process 3 ----------------
/** [model select] -> r14*: attributes relevant to the selection. */
export function selectFocus(c: SelectionContext): Promise<FocusItem[]> {
  const prompt = selectionContext(c) +
    `\nSelect the 2 to 4 columns most worth investigating further for this selection, given the goal.\n` +
    `Return a JSON array of {"column": exact column name, "reason": one short sentence}.`;
  return callModel("p3.select", prompt, z.array(FocusItemSchema).min(1), (items) => {
    const ok = items.filter((i) => colType(c.r1, i.column));
    if (!ok.length) throw new Error("No focus column exists in the profile.");
    return ok.slice(0, 4);
  });
}

/** [model generate]~ -> r15*: follow-up questions. */
export function generateQuestions(c: SelectionContext, r14: FocusItem[]): Promise<string[]> {
  const prompt = selectionContext(c) +
    `\nRelevant columns (r14): ${j(r14)}\n\n` +
    `Write 4 concrete follow-up questions an analyst could ask about this selection. Each should be answerable with one or two charts of this dataset.\n` +
    `Return a JSON array of question strings.`;
  return callModel("p3.generate-questions", prompt, z.array(z.string().min(5).max(300)).min(1), (qs) => qs.slice(0, 6));
}

export const AnswerChartSchema = ChartSpecSchema.extend({ scope: z.enum(["selection", "all"]).default("all") });
export type AnswerChart = z.infer<typeof AnswerChartSchema>;

/** [model generate]~ -> r17*: chart specs that answer the chosen question r16. */
export function generateAnswerCharts(c: SelectionContext, r16: string): Promise<AnswerChart[]> {
  const prompt = selectionContext(c) +
    `\nQuestion chosen by the analyst (r16): "${r16}"\n\n` +
    `Design 1 to 3 charts that answer this question. For each, "scope" says whether it shows only the selected rows ("selection") or all rows ("all").\n` +
    `Return a JSON array of objects: ${CHART_SHAPE.replace("}", ', "scope": "selection"|"all"}')}. The rationale says how the chart answers the question.\n${CHART_RULES}`;
  return callModel("p3.generate-charts", prompt, z.array(AnswerChartSchema).min(1), (charts) => {
    const ok = charts.flatMap((ch) => {
      const v = validateChartSpec(ch, c.r1);
      return v ? [{ ...v, scope: ch.scope }] : [];
    });
    if (!ok.length) throw new Error(`No chart uses existing columns; columns are ${c.r1.columns.map((x) => x.name).join(", ")}`);
    return ok.slice(0, 3);
  });
}

// ---------------- Process 4: r1 + r6 + r7* + r18 -> [model generate]~ -> r19 + r20* ----------------
export async function answerQuestion(r1: DataProfile, r6: Row[], r8: DashboardSpec, r18: string) {
  const views = r8.views.map((v) => ({ id: v.id, title: v.spec.title, x: v.spec.x, xType: colType(r1, v.spec.x), y: v.spec.y, aggregate: v.spec.aggregate }));
  const prompt = `Dataset profile (r1):\n${profileText(r1)}\n\nData (r6, CSV${r6.length > 1000 ? ", evenly sampled to 1000 rows" : ", all rows"}):\n${rowsToCsv(r6, 1000)}\n\n` +
    `Charts on the dashboard (r7):\n${j(views)}\n\nQuestion (r18): "${r18}"\n\n` +
    `Answer the question from the data in 2-5 sentences, citing numbers. Then point to the parts of the dashboard charts that support the answer.\n` +
    `Return JSON: {"answer": string, "highlights": [{"viewId": id of a chart above, "values": [x categories to highlight] or null, "range": [from, to] on the x axis or null}]}.\n` +
    `Use "values" for nominal x columns, and "range" for quantitative columns (numbers) or temporal columns (ISO dates "YYYY-MM-DD"). Only highlight charts that are relevant.`;
  const schema = z.object({ answer: z.string().min(1), highlights: z.array(HighlightSchema).default([]) });
  return callModel("p4.generate", prompt, schema, (out) => {
    const highlights = out.highlights.filter((h) => {
      const view = r8.views.find((v) => v.id === h.viewId);
      if (!view) return false;
      const t = colType(r1, view.spec.x);
      if (t === "nominal") return !!h.values?.length;
      return !!h.range && h.range.every((x) => (t === "temporal" ? Number.isFinite(Date.parse(String(x))) : Number.isFinite(Number(x))));
    });
    return { answer: out.answer, highlights };
  });
}

// ---------------- Process 5 ----------------
/** [model generate]~ r24 -> r26: the narrative of the story. */
export function writeNarrative(r24: ExtractedViews): Promise<string> {
  const prompt = `Selected dashboard views with the aggregated data each chart shows (r24):\n${j(r24)}\n\n` +
    `Write a short data story (3-6 paragraphs) for a general audience that walks through these charts in a sensible order and draws out the main findings with concrete numbers. ` +
    `Refer to each chart once with the marker [chart:VIEW_ID] on its own line where the chart should appear.\n` +
    `Return JSON: {"narrative": string}.`;
  return callModel("p5.generate", prompt, z.object({ narrative: z.string().min(20) }), (o) => {
    const ids = r24.views.map((v) => v.id);
    if (!ids.some((id) => o.narrative.includes(`[chart:${id}]`))) throw new Error(`Narrative must reference charts with markers like [chart:${ids[0]}]`);
    return o;
  }).then((o) => o.narrative);
}

/** Removes executable content from model-generated HTML before it is rendered. */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<(iframe|object|embed|link|meta|base)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, "$1=\"#\"");
}

/** [model translate]~ r26 (+ r25 ids) -> r27: the story as HTML with chart placeholders. */
export function narrativeToHtml(r26: string, charts: { id: string; title: string }[]): Promise<string> {
  const prompt = `Narrative (r26):\n${r26}\n\nAvailable chart images (r25): ${j(charts)}\n\n` +
    `Translate the narrative into a single self-contained HTML fragment for a one-page data story: a <style> block and semantic markup (h1, p, figure, figcaption). ` +
    `Replace every [chart:ID] marker with a <figure> that contains the placeholder {{chart:ID}} (exactly that text) and a figcaption. ` +
    `No JavaScript, no external resources. Keep the text faithful to the narrative.\n` +
    `Return JSON: {"html": string}.`;
  return callModel("p5.translate", prompt, z.object({ html: z.string().min(20) }), (o) => {
    if (!charts.some((c) => o.html.includes(`{{chart:${c.id}}}`))) throw new Error("HTML must contain {{chart:ID}} placeholders.");
    return { html: sanitizeHtml(o.html) };
  }).then((o) => o.html);
}
