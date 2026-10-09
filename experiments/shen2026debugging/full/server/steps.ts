// Model steps. One prompt per operation, built from the representations in the preceding state.
import { callModel, callModelJson } from './llm.ts';
import { validateSpec } from './validate.ts';
import { historyToText } from './context.ts';
import type { Annotation, Candidate, Doc, GenerationContext, Plan } from '../shared/types.ts';
import { describeAnnotation } from '../shared/annotation.ts';

const VL_SCHEMA = 'https://vega.github.io/schema/vega-lite/v5.json';

function contextText(ctx: GenerationContext): string {
  if (ctx.kind === 'history') return historyToText(ctx.history);
  return `# Intended result\n${ctx.intent}` + (ctx.defectiveSpec ? `\n\n# Defective Vega-Lite spec\n${ctx.defectiveSpec}` : '');
}

/** Short text used as the retrieval query context. */
export function contextQuery(ctx: GenerationContext): string {
  if (ctx.kind === 'intent') return ctx.intent;
  const last = ctx.history.rounds.at(-1);
  return `${ctx.history.intent} ${last?.feedbackIntent ?? ''}`;
}

// ---------- process 1: [model_1 translate]~ ----------
export async function translateIntent(question: string, defectiveSpec: string, imagePaths: string[], uploadDir: string): Promise<string> {
  const system = `You are the clarification module of a Vega-Lite debugging assistant. You turn a user's debugging question,
their defective Vega-Lite spec, and any screenshots or sketches into ONE clear text description of the intended visualization result.
Rules:
- Describe what the chart SHOULD look like (mark, encodings, data fields, ordering, colors, labels, interactions) and what is currently wrong.
- Every statement that comes from looking at an image must be wrapped in [from image: ...] so the user can see which parts were interpreted visually.
- Do not write code. Do not propose a fix. Write 3 to 8 sentences of plain prose.
- Reply with the description only.`;
  const prompt = `# Debugging question\n${question}\n\n# Defective Vega-Lite spec\n${defectiveSpec}` +
    (imagePaths.length ? '' : '\n\n(No images were provided.)');
  const out = await callModel({ role: 'model_1', system, prompt, images: imagePaths, readDirs: [uploadDir] });
  return out.trim();
}

// ---------- process 2 / 4: [model_2 generate]~ plans ----------
export async function generatePlans(ctx: GenerationContext): Promise<Plan[]> {
  const system = `You are a Vega-Lite debugging planner. Propose exactly THREE distinct, exploratory debugging plans
(different hypotheses about the cause, or different ways to reach the intended result). Each plan is short and concrete.
Reply ONLY with JSON: {"plans":[{"title":"<max 8 words>","approach":"<1-3 sentences naming the Vega-Lite features involved>"}]}`;
  return callModelJson({ role: 'model_2', system, prompt: contextText(ctx) }, (v) => {
    const plans = (v as { plans?: Plan[] }).plans;
    if (!Array.isArray(plans) || plans.length < 3) throw new Error('need exactly 3 plans');
    return plans.slice(0, 3).map((p) => {
      if (typeof p.title !== 'string' || typeof p.approach !== 'string') throw new Error('plan needs title and approach strings');
      return { title: p.title, approach: p.approach };
    });
  });
}

// ---------- process 2 / 4: [model_2 compose]~ summaries ----------
export async function summarizeDocuments(ctx: GenerationContext, plans: Plan[], documents: Doc[][]): Promise<string[]> {
  const system = `You condense retrieved Vega-Lite knowledge for a debugging task. For EACH plan, read its retrieved documents
and write a summary (2-5 sentences) of only the knowledge that is useful for this debugging task: relevant properties, correct syntax, pitfalls.
Ignore irrelevant documents. Reply ONLY with JSON: {"summaries":["<summary for plan 1>","<summary for plan 2>","<summary for plan 3>"]}`;
  const docsText = plans.map((p, i) => `## Plan ${i + 1}: ${p.title}\n${p.approach}\n` +
    documents[i].map((d, j) => `### Doc ${i + 1}.${j + 1} [${d.source}] ${d.title}\n${d.text}`).join('\n')).join('\n\n');
  return callModelJson({ role: 'model_2', system, prompt: `${contextText(ctx)}\n\n# Retrieved documents per plan\n${docsText}` }, (v) => {
    const s = (v as { summaries?: string[] }).summaries;
    if (!Array.isArray(s) || s.length < plans.length || s.some((x) => typeof x !== 'string')) throw new Error(`need ${plans.length} summary strings`);
    return s.slice(0, plans.length);
  });
}

// ---------- process 2 / 4: [model_2 generate]~ candidate / revised specs ----------
async function generateOneSpec(ctx: GenerationContext, plan: Plan, docs: Doc[], summary: string, index: number): Promise<Candidate> {
  const system = `You are a Vega-Lite expert who fixes defective specifications. Write ONE complete, valid Vega-Lite v5 spec
that follows the given plan and the summarized knowledge, and that produces the intended result.
Keep the user's data source (inline values or url) unchanged. Include "$schema": "${VL_SCHEMA}".
Reply ONLY with JSON: {"explanation":"<1-2 sentences: what you changed and why>","spec":{ ...the Vega-Lite spec object... }}`;
  const prompt = `${contextText(ctx)}\n\n# Plan to follow\n${plan.title}: ${plan.approach}\n\n# Useful knowledge\n${summary}\n\n# Source documents\n` +
    docs.map((d) => `- [${d.source}] ${d.title}`).join('\n');
  let lastErrors: string[] = [];
  let attemptPrompt = prompt;
  let result: { explanation: string; spec: string } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    result = await callModelJson({ role: 'model_2', system, prompt: attemptPrompt }, (v) => {
      const o = v as { explanation?: unknown; spec?: unknown };
      if (!o.spec || typeof o.spec !== 'object') throw new Error('spec must be an object');
      return { explanation: String(o.explanation ?? ''), spec: JSON.stringify(o.spec, null, 2) };
    });
    const check = validateSpec(result.spec);
    if (check.valid) return { id: `c${Date.now()}-${index}`, planIndex: index, spec: result.spec, explanation: result.explanation, valid: true, errors: [] };
    lastErrors = check.errors;
    attemptPrompt = `${prompt}\n\n# Your previous spec failed to compile\n${result.spec}\nErrors:\n${check.errors.join('\n')}\nFix these errors.`;
  }
  return { id: `c${Date.now()}-${index}`, planIndex: index, spec: result!.spec, explanation: result!.explanation, valid: false, errors: lastErrors };
}

export async function generateSpecs(ctx: GenerationContext, plans: Plan[], documents: Doc[][], summaries: string[]): Promise<Candidate[]> {
  const settled = await Promise.allSettled(plans.map((p, i) => generateOneSpec(ctx, p, documents[i] ?? [], summaries[i] ?? '', i)));
  return settled.map((s, i) => s.status === 'fulfilled' ? s.value : {
    id: `c${Date.now()}-${i}`, planIndex: i, spec: '{}', explanation: 'Generation failed', valid: false, errors: [String((s.reason as Error)?.message ?? s.reason)],
  });
}

// ---------- process 3 / 4: [model_2 compose]~ feedback_intent ----------
export async function composeFeedback(ctx: GenerationContext, spec: string, annotation: Annotation | null, feedbackText: string): Promise<string> {
  const system = `You are the feedback module of a Vega-Lite debugging assistant. The user selected a candidate chart, sketched on it,
and wrote feedback. Combine the sketch annotations (given as shapes with pixel and data coordinates), the written feedback, the current code,
and the original intent into ONE precise feedback instruction for the next debugging round.
State concretely what must change in the chart, refer to data values/fields (not pixels), and keep what already works.
Reply with the instruction only (2-6 sentences, no code).`;
  const prompt = `${contextText(ctx)}\n\n# Currently selected spec\n${spec}\n\n# Sketch annotations on the rendered chart\n${describeAnnotation(annotation)}\n\n# Written feedback\n${feedbackText || '(none)'}`;
  return (await callModel({ role: 'model_2', system, prompt })).trim();
}
