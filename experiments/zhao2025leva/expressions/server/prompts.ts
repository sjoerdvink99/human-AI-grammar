// One prompt per [model …] operation in the design. Each prompt is built only from
// the representations present in the state that precedes the operation.
import { callModel } from './model';
import type {
  AssessedInsight, ComputedInsight, FunctionCall, InsightTypeChoice, SelectionContext,
  SourceLocation, SystemSpec, TextInsight, TourStep,
} from '../src/types';
import { INSIGHT_TYPES } from '../src/types';
import { validateFunctionCalls } from '../src/tools/analysis';
import type { DataContext } from '../src/tools/dataSummary';

type Hist = { time: string; kind: string; summary: string }[];

const SYSTEM = 'You are a component of a visual analytics application. Follow the output schema exactly. Be concrete, quantitative and concise. Never invent columns, views or values that are not in the context.';

const j = (x: unknown) => JSON.stringify(x, null, 1);
const dataBlock = (d: DataContext, withRows = false) =>
  `DATASET "${d.name}" (${d.rowCount} rows): ${d.description}\nCOLUMNS:\n${d.columns.map((c) => `- ${c.name} [${c.type}]: ${c.summary}`).join('\n')}` +
  (withRows ? `\nROWS (${d.rowsNote}):\n${d.rowsCsv}` : '');
const specBlock = (s: SystemSpec) =>
  `SYSTEM SPEC:\n${j({ name: s.name, purpose: s.purpose, views: s.views })}`;

// ---------- Process 1: [model generate]~ system_spec -> tour_steps ----------
export async function generateTourSteps(spec: SystemSpec): Promise<TourStep[]> {
  const out = await callModel<{ steps: TourStep[] }>({
    op: 'P1 generate tour_steps',
    system: SYSTEM,
    prompt: `Write a guided onboarding tour for this application. Produce 5 to 9 steps in a sensible learning order. Each step targets exactly one component by its id, has a short title (max 6 words) and a body of 1-3 sentences that tells the user what the component is for and what to try, using the actual dataset and view names where helpful.\n\nSYSTEM SPEC:\n${j(spec)}`,
    schema: {
      type: 'object',
      properties: { steps: { type: 'array', items: { type: 'object', properties: { targetId: { type: 'string', enum: spec.components.map((c) => c.id) }, title: { type: 'string' }, body: { type: 'string' } }, required: ['targetId', 'title', 'body'] } } },
      required: ['steps'],
    },
  });
  const ids = new Set(spec.components.map((c) => c.id));
  const steps = (out.steps || []).filter((s) => ids.has(s.targetId) && s.title && s.body);
  if (!steps.length) throw new Error('model produced no valid tour steps');
  return steps;
}

// ---------- Process 2 ----------
export interface P2Context { system_spec: SystemSpec; task: string; data: DataContext; history: Hist; selection_context: SelectionContext }

const p2Block = (c: P2Context) =>
  `${specBlock(c.system_spec)}\n\nANALYSIS TASK: ${c.task || '(none given — assume general exploration)'}\n\n${dataBlock(c.data)}\n\nRECENT HISTORY:\n${j(c.history)}\n\nSELECTION CONTEXT (selection vs. rest of data):\n${j(c.selection_context)}`;

/** [model select] -> function_calls */
export async function selectFunctions(c: P2Context): Promise<FunctionCall[]> {
  const fnNames = c.system_spec.analysisFunctions.map((f) => f.name);
  const out = await callModel<{ calls: FunctionCall[] }>({
    op: 'P2 select function_calls',
    system: SYSTEM,
    prompt: `The user just selected data in a chart. Choose 3 to 6 analysis function calls that would reveal the most relevant insights about this selection given the task. Only use functions from the library, and only pass column names of the required type. Avoid redundant calls; do not repeat calls already reflected in the history unless the selection is different.\n\nFUNCTION LIBRARY:\n${j(c.system_spec.analysisFunctions)}\n\n${p2Block(c)}`,
    schema: {
      type: 'object',
      properties: { calls: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', enum: fnNames }, args: { type: 'object', additionalProperties: { type: 'string' } }, rationale: { type: 'string' } }, required: ['name', 'args', 'rationale'] } } },
      required: ['calls'],
    },
  });
  const valid = validateFunctionCalls(out.calls || [], { columns: c.system_spec.dataset.columns });
  if (!valid.length) throw new Error('model chose no valid function calls');
  return valid.slice(0, 6);
}

/** [model evaluate]~ computed_insights -> assessed_insights */
export async function evaluateInsights(c: P2Context & { computed_insights: ComputedInsight[] }): Promise<AssessedInsight[]> {
  const out = await callModel<{ assessments: { id: string; score: number; verdict: AssessedInsight['verdict']; explanation: string }[] }>({
    op: 'P2 evaluate computed_insights',
    system: SYSTEM,
    prompt: `Assess each computed insight about the user's selection. Score 0..1 for how relevant and interesting it is for the analysis task (consider effect size, sample size n=${c.selection_context.count}, and novelty with respect to the history). Verdict: "key" (score ≥ 0.7), "supporting" (0.4–0.7) or "minor" (< 0.4). Explanation: one or two sentences saying what it means for the task and any caveat. Assess every insight id exactly once.\n\nCOMPUTED INSIGHTS:\n${j(c.computed_insights.map(({ id, call, statement, values }) => ({ id, function: call.name, args: call.args, statement, values })))}\n\n${p2Block(c)}`,
    schema: {
      type: 'object',
      properties: { assessments: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', enum: c.computed_insights.map((x) => x.id) }, score: { type: 'number' }, verdict: { type: 'string', enum: ['key', 'supporting', 'minor'] }, explanation: { type: 'string' } }, required: ['id', 'score', 'verdict', 'explanation'] } } },
      required: ['assessments'],
    },
  });
  const byId = new Map((out.assessments || []).map((a) => [a.id, a]));
  return c.computed_insights
    .map((ci) => {
      const a = byId.get(ci.id);
      const score = Math.max(0, Math.min(1, Number(a?.score ?? 0)));
      return { ...ci, score, verdict: a?.verdict ?? 'minor', explanation: a?.explanation ?? '(not assessed by the model)' };
    })
    .sort((x, y) => y.score - x.score);
}

// ---------- Process 3 ----------
/** [model select] -> insight_types */
export async function selectInsightTypes(c: P2Context): Promise<InsightTypeChoice[]> {
  const out = await callModel<{ types: InsightTypeChoice[] }>({
    op: 'P3 select insight_types',
    system: SYSTEM,
    prompt: `The user selected data in a chart and wants to explore it through questions. Choose the 2 to 4 insight types (from: ${INSIGHT_TYPES.join(', ')}) that are most promising for this selection and task, with a one-sentence reason each.\n\n${p2Block(c)}`,
    schema: {
      type: 'object',
      properties: { types: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: [...INSIGHT_TYPES] }, reason: { type: 'string' } }, required: ['type', 'reason'] } } },
      required: ['types'],
    },
  });
  const seen = new Set<string>();
  const types = (out.types || []).filter((t) => INSIGHT_TYPES.includes(t.type) && !seen.has(t.type) && seen.add(t.type));
  if (!types.length) throw new Error('model chose no valid insight types');
  return types;
}

/** [model generate]~ -> proposed_questions */
export async function proposeQuestions(c: P2Context & { insight_types: InsightTypeChoice[] }): Promise<string[]> {
  const out = await callModel<{ questions: string[] }>({
    op: 'P3 generate proposed_questions',
    system: SYSTEM,
    prompt: `Propose 4 short, specific analytical questions about the selected data that the user could explore next. Cover the given insight types, refer to real column names, and keep each question under 20 words. Questions must be answerable from the dataset.\n\nINSIGHT TYPES:\n${j(c.insight_types)}\n\n${p2Block(c)}`,
    schema: { type: 'object', properties: { questions: { type: 'array', items: { type: 'string' } } }, required: ['questions'] },
  });
  const qs = (out.questions || []).map((q) => q.trim()).filter(Boolean).slice(0, 6);
  if (!qs.length) throw new Error('model proposed no questions');
  return qs;
}

/** [model generate]~ chosen_question -> text_insights */
export async function generateTextInsights(c: P2Context & { chosen_question: string }): Promise<TextInsight[]> {
  const out = await callModel<{ insights: TextInsight[] }>({
    op: 'P3 generate text_insights',
    system: SYSTEM,
    prompt: `Answer the chosen question about the user's selection with 2 to 4 text insights. Each insight has a short title, 1-3 sentences of text with concrete numbers, its insight type (one of ${INSIGHT_TYPES.join(', ')}), and the evidence (which statistics or rows support it). Base numbers only on the selection context and the rows provided.\n\nCHOSEN QUESTION: ${c.chosen_question}\n\n${p2Block(c)}\n\nROWS (${c.data.rowsNote}):\n${c.data.rowsCsv}`,
    schema: {
      type: 'object',
      properties: { insights: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' }, insight_type: { type: 'string', enum: [...INSIGHT_TYPES] }, evidence: { type: 'string' } }, required: ['title', 'text', 'insight_type', 'evidence'] } } },
      required: ['insights'],
    },
  });
  const ins = (out.insights || []).filter((i) => i.title && i.text && INSIGHT_TYPES.includes(i.insight_type));
  if (!ins.length) throw new Error('model produced no valid text insights');
  return ins;
}

// ---------- Process 4: [model generate]~ question -> answer + source_locations ----------
export async function answerQuestion(c: { system_spec: SystemSpec; data: DataContext; question: string }): Promise<{ answer: string; source_locations: SourceLocation[] }> {
  const views = c.system_spec.views;
  const out = await callModel<{ answer: string; source_locations: SourceLocation[] }>({
    op: 'P4 generate answer',
    system: SYSTEM,
    prompt: `Answer the user's question about the dataset in 2-5 sentences with concrete numbers. Then list 1 to 4 source locations: places in the existing views where the evidence for the answer can be seen. Each location names a viewId, a field shown in that view (its x or y field), and either a numeric range [min, max] (for numeric fields) or a list of categories (for categorical fields), plus a short note. If the rows shown are a sample, say the numbers are approximate.\n\n${specBlock(c.system_spec)}\n\n${dataBlock(c.data, true)}\n\nQUESTION: ${c.question}`,
    schema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        source_locations: { type: 'array', items: { type: 'object', properties: { viewId: { type: 'string', enum: views.map((v) => v.id) }, field: { type: 'string' }, range: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, categories: { type: 'array', items: { type: 'string' } }, note: { type: 'string' } }, required: ['viewId', 'field', 'note'] } },
      },
      required: ['answer', 'source_locations'],
    },
  });
  return { answer: out.answer, source_locations: out.source_locations || [] };
}

// ---------- Process 5 ----------
export interface ShotRef { figure: string; title: string; entry: string }

/** [model generate]~ selected_history -> report_draft */
export async function generateReportDraft(c: { selected_history: unknown[]; screenshots: ShotRef[] }): Promise<string> {
  const out = await callModel<{ draft: string }>({
    op: 'P5 generate report_draft',
    system: SYSTEM,
    prompt: `Write an analysis report (300-600 words) narrating the exploration path below: what the analyst looked at, what was found, and conclusions with numbers. Use plain text with markdown headings (#, ##), bullet lists (-) and **bold**. Refer to screenshots as "Figure figN" using the figure ids given, placing a line "[[figN]]" where each figure should appear. Start with a "# Title" line.\n\nSELECTED HISTORY (in order):\n${j(c.selected_history)}\n\nSCREENSHOTS:\n${j(c.screenshots)}`,
    schema: { type: 'object', properties: { draft: { type: 'string' } }, required: ['draft'] },
  });
  if (!out.draft?.trim()) throw new Error('empty draft');
  return out.draft;
}

/** [model translate]~ report_draft -> report_latex */
export async function translateToLatex(c: { report_draft: string; screenshots: ShotRef[] }): Promise<string> {
  const out = await callModel<{ latex: string }>({
    op: 'P5 translate report_latex',
    system: SYSTEM,
    prompt: `Translate the report draft into a complete LaTeX article. Use ONLY this subset: \\documentclass{article}, \\usepackage{graphicx}, \\title{}, \\author{}, \\date{}, \\begin{document}, \\maketitle, \\begin{abstract}...\\end{abstract}, \\section{}, \\subsection{}, \\textbf{}, \\emph{}, \\texttt{}, itemize/enumerate with \\item, \\begin{figure}[h] \\centering \\includegraphics[width=0.8\\linewidth]{figN} \\caption{...} \\label{fig:figN} \\end{figure}, \\ref{fig:figN}, \\%, \\&, \\$, \\_. Write a short abstract. Place each [[figN]] marker as a figure environment with a caption based on the screenshot title. Escape special characters.\n\nSCREENSHOTS:\n${j(c.screenshots)}\n\nDRAFT:\n${c.report_draft}`,
    schema: { type: 'object', properties: { latex: { type: 'string' } }, required: ['latex'] },
  });
  if (!out.latex?.includes('\\begin{document}')) throw new Error('LaTeX output lacks \\begin{document}');
  return out.latex;
}
