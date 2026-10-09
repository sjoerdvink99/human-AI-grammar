// All [model …] operations of the design. One prompt per operation, built only from the
// representations present in the state before that operation.
import { z } from "zod";
import { callModel } from "./llm.ts";
import { FUNCTION_CATALOG } from "./insightFunctions.ts";
import {
  INSIGHT_TYPES,
  type AssessedInsight,
  type ComputedInsight,
  type FunctionCall,
  type History,
  type HistoryStep,
  type InsightType,
  type Review,
  type SelectionContext,
  type SystemSpec,
  type TextInsight,
  type TourStep,
  type ViewId,
} from "../shared/types.ts";

const VIEW_IDS = ["scatter", "bar", "timeline", "table"] as const;
const BASE_SYSTEM =
  "You are the language-model component of a visual analytics assistant. You answer only with JSON matching the given schema. Be concrete, cite numbers, and never invent data that is not in the context. Text you write is shown to the analyst: never mention internal identifiers such as insight ids (ci0, ci1…) or function names.";

const j = (x: unknown) => JSON.stringify(x, null, 1);

function historySummary(history: History): string {
  const steps = history.rounds.flatMap((r) => r.steps).slice(-6);
  if (!steps.length) return "(no previous steps)";
  return steps.map((s) => `- [${s.mode}] ${s.selection.description}: ${s.insights.map((i) => i.text).join(" | ")}`).join("\n");
}

function rowsCsv(rows: Review[], selected?: Set<number>): string {
  const head = "id,hotel,city,category,date,price,rating" + (selected ? ",selected" : "") + ",text";
  return [
    head,
    ...rows.map(
      (r) =>
        `${r.id},${r.hotel},${r.city},${r.category},${r.date},${r.price},${r.rating}${selected ? "," + (selected.has(r.id) ? 1 : 0) : ""},"${r.text.replace(/"/g, "'")}"`,
    ),
  ].join("\n");
}

// ───────────────────────── Process 1: onboarding tutorial ─────────────────────────

/** P1 [model generate]~ : system_spec → tour_steps* */
export async function generateTourSteps(spec: SystemSpec): Promise<TourStep[]> {
  const targets = [...VIEW_IDS, "chat", "stream"] as const;
  const out = await callModel({
    step: "P1 model generate tour_steps",
    system: BASE_SYSTEM,
    prompt: `Write a step-by-step onboarding tour for first-time users of this visual analytics system.
Explain each view's visual encodings (what position, color, size and shape mean), how to interact with it, and how the views are linked to each other.
Add one step for the assistant chat panel (target "chat": recommends insights or questions about selections and answers free questions) and one for the interaction stream (target "stream": a timeline of saved steps from which reports can be generated).
Use 6 to 9 steps, each with a short title and a body of 1–3 sentences in second person.

System specification:
${j(spec)}`,
    jsonSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: { target: { type: "string", enum: targets }, title: { type: "string" }, body: { type: "string" } },
            required: ["target", "title", "body"],
          },
        },
      },
      required: ["steps"],
    },
    validate: z.object({
      steps: z.array(z.object({ target: z.enum(targets), title: z.string().min(1), body: z.string().min(1) })).min(3).max(12),
    }),
  });
  return out.steps;
}

// ───────────────────────── Process 2: direct insight recommendation ─────────────────────────

/** P2 [model select] : system_spec + task + data + views + history + selection_context → function_calls* */
export async function selectFunctions(
  spec: SystemSpec,
  task: string,
  ctx: SelectionContext,
  history: History,
): Promise<FunctionCall[]> {
  const names = FUNCTION_CATALOG.map((f) => f.name);
  const out = await callModel({
    step: "P2 model select function_calls",
    system: BASE_SYSTEM,
    prompt: `The analyst made a selection in the visual analytics system. Choose 3 to 5 analytical functions (with arguments) whose results would best help with the analyst's task for this selection. Avoid repeating what earlier steps already found.

Analyst task: ${task || "(not stated — explore freely)"}

Available functions:
${j(FUNCTION_CATALOG)}

System specification (views and encodings):
${j(spec.views.map((v) => ({ id: v.id, title: v.title, encodings: v.encodings })))}

Selection context:
${j({ ...ctx, sampleTexts: undefined })}

Previous steps:
${historySummary(history)}`,
    jsonSchema: {
      type: "object",
      properties: {
        calls: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", enum: names },
              field: { type: "string" },
              direction: { type: "string", enum: ["high", "low"] },
              k: { type: "integer" },
            },
            required: ["name"],
          },
        },
      },
      required: ["calls"],
    },
    validate: z.object({
      calls: z
        .array(
          z.object({
            name: z.enum(names as [FunctionCall["name"], ...FunctionCall["name"][]]),
            field: z.string().optional(),
            direction: z.enum(["high", "low"]).optional(),
            k: z.number().optional(),
          }),
        )
        .min(1)
        .max(6),
    }),
  });
  return out.calls.map(({ name, ...rest }) => ({
    name,
    args: Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Record<string, string | number>,
  }));
}

/** P2 [model evaluate]~ : … + computed_insights* → assessed_insights* */
export async function assessInsights(
  spec: SystemSpec,
  task: string,
  ctx: SelectionContext,
  insights: ComputedInsight[],
  history: History,
): Promise<AssessedInsight[]> {
  if (!insights.length) return [];
  const ids = insights.map((i) => i.id);
  const out = await callModel({
    step: "P2 model evaluate computed_insights",
    system: BASE_SYSTEM,
    prompt: `Rule-based functions computed the insights below for the analyst's current selection.
Assess each one: give a relevance score from 0 to 1 for the analyst's task (lower it for trivial or already-known findings), a one or two sentence plain-language explanation of what it means for the task, and the view where it should be annotated (scatter, bar, timeline or table).

Analyst task: ${task || "(not stated — explore freely)"}

Views:
${j(spec.views.map((v) => ({ id: v.id, title: v.title, chart: v.chart })))}

Selection context:
${j({ ...ctx, sampleTexts: undefined })}

Computed insights:
${j(insights.map((i) => ({ id: i.id, function: i.function, args: i.args, description: i.description })))}

Previous steps:
${historySummary(history)}`,
    jsonSchema: {
      type: "object",
      properties: {
        assessments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", enum: ids },
              score: { type: "number" },
              explanation: { type: "string" },
              view: { type: "string", enum: VIEW_IDS },
            },
            required: ["id", "score", "explanation", "view"],
          },
        },
      },
      required: ["assessments"],
    },
    validate: z.object({
      assessments: z.array(
        z.object({ id: z.string(), score: z.number(), explanation: z.string().min(1), view: z.enum(VIEW_IDS) }),
      ),
    }),
  });
  const byId = new Map(insights.map((i) => [i.id, i]));
  return out.assessments
    .filter((a) => byId.has(a.id))
    .map((a) => ({ ...byId.get(a.id)!, score: Math.max(0, Math.min(1, a.score)), explanation: a.explanation, view: a.view as ViewId }))
    .sort((a, b) => b.score - a.score);
}

// ───────────────────────── Process 3: question-led exploration ─────────────────────────

/** P3 [model select] : … + selection_context → insight_types* */
export async function selectInsightTypes(spec: SystemSpec, task: string, ctx: SelectionContext, history: History): Promise<InsightType[]> {
  const out = await callModel({
    step: "P3 model select insight_types",
    system: BASE_SYSTEM,
    prompt: `The analyst selected reviews in the visual analytics system. Pick the 2 or 3 kinds of insight that are most relevant to look for in the selected review texts, given the task.

Kinds: ${INSIGHT_TYPES.join(", ")}

Analyst task: ${task || "(not stated — explore freely)"}
Dataset: ${spec.dataset.description}
Selection context:
${j(ctx)}

Previous steps:
${historySummary(history)}`,
    jsonSchema: {
      type: "object",
      properties: { types: { type: "array", items: { type: "string", enum: INSIGHT_TYPES } } },
      required: ["types"],
    },
    validate: z.object({ types: z.array(z.enum(INSIGHT_TYPES)).min(1).max(4) }),
  });
  return Array.from(new Set(out.types));
}

/** P3 [model generate]~ : … + insight_types* → proposed_questions* */
export async function proposeQuestions(
  spec: SystemSpec,
  task: string,
  ctx: SelectionContext,
  types: InsightType[],
  history: History,
): Promise<string[]> {
  const out = await callModel({
    step: "P3 model generate proposed_questions",
    system: BASE_SYSTEM,
    prompt: `Propose 3 or 4 short, specific questions the analyst could ask about the selected reviews. Each question must serve the analyst's task, focus on one of the insight kinds below, and be answerable by reading the selected review texts.

Insight kinds: ${types.join(", ")}
Analyst task: ${task || "(not stated — explore freely)"}
Dataset: ${spec.dataset.description}
Selection context:
${j(ctx)}

Previous steps (do not repeat questions already answered):
${historySummary(history)}`,
    jsonSchema: {
      type: "object",
      properties: { questions: { type: "array", items: { type: "string" } } },
      required: ["questions"],
    },
    validate: z.object({ questions: z.array(z.string().min(5)).min(1).max(6) }),
  });
  return out.questions;
}

/** P3 [model generate]~ : … + chosen_question → text_insights* (reads the selected text data) */
export async function analyzeText(
  spec: SystemSpec,
  task: string,
  ctx: SelectionContext,
  question: string,
  selectedRows: Review[],
): Promise<TextInsight[]> {
  const rows = selectedRows.slice(0, 120);
  const allowed = new Set(rows.map((r) => r.id));
  const out = await callModel({
    step: "P3 model generate text_insights",
    system: BASE_SYSTEM,
    prompt: `Answer the analyst's chosen question by reading the selected reviews below. Return 2 to 4 findings. Each finding is one or two sentences with counts where possible, lists the ids of the reviews that support it as evidence (only ids from the list), and names the view where it should be annotated (scatter, bar, timeline or table).

Chosen question: ${question}
Analyst task: ${task || "(not stated)"}
Views: ${spec.views.map((v) => `${v.id} (${v.title})`).join(", ")}
Selection: ${ctx.selection.description} (${ctx.selection.count} reviews${selectedRows.length > rows.length ? `, first ${rows.length} shown` : ""})

Selected reviews (CSV):
${rowsCsv(rows)}`,
    jsonSchema: {
      type: "object",
      properties: {
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              finding: { type: "string" },
              evidence: { type: "array", items: { type: "integer" } },
              view: { type: "string", enum: VIEW_IDS },
            },
            required: ["finding", "evidence", "view"],
          },
        },
      },
      required: ["findings"],
    },
    validate: z.object({
      findings: z.array(z.object({ finding: z.string().min(1), evidence: z.array(z.number()), view: z.enum(VIEW_IDS) })).min(1).max(6),
    }),
  });
  // Enforce: evidence must refer into the selected text data.
  return out.findings.map((f) => ({ ...f, evidence: f.evidence.filter((id) => allowed.has(id)) }));
}

// ───────────────────────── Process 4: open-question answering ─────────────────────────

/** P4 [model generate]~ : system_spec + data + views + question → answer + source_locations* */
export async function answerQuestion(
  spec: SystemSpec,
  data: Review[],
  viewsState: { description: string; selectionIds: number[] },
  question: string,
): Promise<{ answer: string; sources: number[]; view: ViewId }> {
  const shown = data; // all reviews are displayed; the selection is marked in the CSV
  const selected = new Set(viewsState.selectionIds);
  const out = await callModel({
    step: "P4 model generate answer",
    system: BASE_SYSTEM,
    prompt: `The analyst asks a follow-up question about the data currently displayed in the visual analytics system. Answer in 1–4 sentences using only the data below; compute counts and averages carefully. Prices are in EUR (write €). List the ids of the reviews that support the answer (at most 40; only ids from the data), and the view where they are best highlighted.

Question: ${question}

System specification:
${j(spec.views.map((v) => ({ id: v.id, title: v.title, encodings: v.encodings })))}

Current view state: ${viewsState.description}

Displayed data (CSV, ${shown.length} rows; selected=1 marks the analyst's current selection):
${rowsCsv(shown, selected)}`,
    jsonSchema: {
      type: "object",
      properties: {
        answer: { type: "string" },
        sources: { type: "array", items: { type: "integer" } },
        view: { type: "string", enum: VIEW_IDS },
      },
      required: ["answer", "sources", "view"],
    },
    validate: z.object({ answer: z.string().min(1), sources: z.array(z.number()), view: z.enum(VIEW_IDS) }),
  });
  const valid = new Set(shown.map((r) => r.id));
  return { ...out, sources: out.sources.filter((id) => valid.has(id)).slice(0, 40) };
}

// ───────────────────────── Process 5: selective report generation ─────────────────────────

export interface ScreenshotRef {
  name: string; // e.g. "shot3"
  caption: string;
}

/** P5 [model generate]~ : selected_history + screenshots* → report_draft */
export async function draftReport(steps: HistoryStep[], task: string, shots: ScreenshotRef[]): Promise<string> {
  const out = await callModel({
    step: "P5 model generate report_draft",
    system: BASE_SYSTEM,
    prompt: `Write a concise analysis report (Markdown) of the exploration round below. Structure: a title line starting with "# ", a short introduction stating the task, one "## " section per meaningful step describing the selection and its insights (merge redundant steps), and a "## Conclusions" section. Refer to screenshots by writing [figure: NAME] on its own line where a screenshot supports the text, using only these names: ${shots.map((s) => s.name).join(", ") || "(none)"}.

Analyst task: ${task || "(not stated)"}

Screenshots:
${j(shots)}

Saved steps of the round:
${j(steps.map((s) => ({ time: s.time, mode: s.mode, selection: s.selection.description, count: s.selection.count, question: s.question, insights: s.insights.map((i) => ({ text: i.text, detail: i.detail })) })))}`,
    jsonSchema: { type: "object", properties: { markdown: { type: "string" } }, required: ["markdown"] },
    validate: z.object({ markdown: z.string().min(20) }),
  });
  return out.markdown;
}

/** P5 [model translate]~ : report_draft + screenshots* → report_latex */
export async function draftToLatex(draft: string, shots: ScreenshotRef[]): Promise<string> {
  const out = await callModel({
    step: "P5 model translate report_latex",
    system: BASE_SYSTEM,
    prompt: `Translate this report into LaTeX Beamer slides. Output a complete document: \\documentclass{beamer}, \\title{...}, \\begin{document}, a title frame with \\titlepage, then one frame per section using \\begin{frame}{Title} ... \\end{frame}. Use itemize with at most 5 short bullets per frame, \\textbf and \\emph for emphasis. Include screenshots with \\includegraphics[width=0.8\\linewidth]{NAME} using only these names: ${shots.map((s) => s.name).join(", ") || "(none)"}; put at most one figure per frame, and give figure frames at most 2 bullets. Do not use other packages or macros.

Report draft:
${draft}`,
    jsonSchema: { type: "object", properties: { latex: { type: "string" } }, required: ["latex"] },
    validate: z.object({ latex: z.string().refine((s) => s.includes("\\begin{frame}"), "must contain Beamer frames") }),
  });
  return out.latex;
}
