// Model operations. One prompt per operation, built only from the representations in the
// preceding state of the design. model_1 = intent translator (vision), model_2 = repair agent.
import { callModel, type ModelImage } from './llm.js';
import type { Annotation, Candidate, Doc, HistoricalContext, RepairContext, Summary } from '../shared/types.js';

const MODEL_1_SYSTEM = `You are model_1, an intent translator for a chart-repair assistant.
Users bring a question about a Vega-Lite chart that does not behave as they want, the defective
specification, and sometimes screenshots. Your job is to translate these into a clear, self-contained
statement of the user's intent for the chart, as plain prose. Do not write code. Respond only through
the structured output.`;

const MODEL_2_SYSTEM = `You are model_2, a Vega-Lite (v5) chart-repair agent. You plan documentation look-ups,
summarise documentation, write repaired Vega-Lite specifications, and translate user feedback on charts into
revision instructions. Respond only through the structured output.`;

function contextBlock(ctx: RepairContext): string {
  if (ctx.kind === 'intent') return `INTENT:\n${ctx.intent}`;
  return `HISTORICAL CONTEXT (JSON record of the original request and every revision round so far; the last round's feedbackIntent is the change requested now, applied to that round's spec):\n${JSON.stringify(ctx.history, null, 2)}`;
}

function requireText(s: unknown, what: string): string {
  if (typeof s !== 'string' || !s.trim()) throw new Error(`model returned empty ${what}`);
  return s.trim();
}

// ---- process 1: [model_1 translate]~  question + defective_spec + images -> intent
export async function translateIntent(input: {
  question: string;
  defectiveSpec: string;
  images: ModelImage[];
}): Promise<string> {
  const prompt = `QUESTION FROM THE USER:\n${input.question}

DEFECTIVE VEGA-LITE SPECIFICATION:\n${input.defectiveSpec}

${input.images.length ? `${input.images.length} screenshot(s) of the chart are attached.` : 'No screenshots were provided.'}

Write the user's intent: what the chart should show and which problems must be fixed. Later steps will NOT
see the defective specification, so the intent must be self-contained: name the data source (inline values
or URL, quoted exactly, including small inline datasets verbatim when they are short), the exact field names
and their types, the intended mark and encodings, and the concrete defects to fix. 3-8 sentences or a short list.`;
  const out = await callModel<{ intent: string }>({
    system: MODEL_1_SYSTEM,
    prompt,
    images: input.images,
    schema: {
      type: 'object',
      properties: { intent: { type: 'string', description: 'self-contained intent in prose' } },
      required: ['intent'],
    },
  });
  return requireText(out.intent, 'intent');
}

// ---- processes 2 & 4: [model_2 generate]~  intent | historical_context -> plans*
export async function generatePlans(ctx: RepairContext): Promise<string[]> {
  const out = await callModel<{ plans: string[] }>({
    system: MODEL_2_SYSTEM,
    prompt: `${contextBlock(ctx)}

Plan which parts of the Vega-Lite documentation must be consulted to produce a correct chart.
Return 3-5 plan steps. Each step is one short documentation search query naming the concepts involved
(e.g. "sort bars descending by aggregated value", "parse date strings for temporal axis").`,
    schema: {
      type: 'object',
      properties: { plans: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 } },
      required: ['plans'],
    },
  });
  const plans = (out.plans ?? []).map((p) => String(p).trim()).filter(Boolean);
  if (!plans.length) throw new Error('model returned no plans');
  return plans.slice(0, 6);
}

// ---- processes 2 & 4: [model_2 compose]~  context + plans* + documents* -> summaries*
export async function summarizeDocuments(ctx: RepairContext, plans: string[], docs: Doc[]): Promise<Summary[]> {
  const out = await callModel<{ summaries: { docId: string; summary: string }[] }>({
    system: MODEL_2_SYSTEM,
    prompt: `${contextBlock(ctx)}

PLAN:\n${plans.map((p, i) => `${i + 1}. ${p}`).join('\n')}

DOCUMENTS:\n${docs.map((d) => `[${d.id}] ${d.title}\n${d.text}`).join('\n\n')}

For each document, write a 1-3 sentence summary of only what is relevant to the plan and the chart
being repaired, including concrete property names and JSON snippets. If a document is irrelevant, say so
in a few words. Use the document ids given in brackets.`,
    schema: {
      type: 'object',
      properties: {
        summaries: {
          type: 'array',
          items: {
            type: 'object',
            properties: { docId: { type: 'string' }, summary: { type: 'string' } },
            required: ['docId', 'summary'],
          },
        },
      },
      required: ['summaries'],
    },
  });
  const byId = new Map(docs.map((d) => [d.id, d]));
  const summaries = (out.summaries ?? [])
    .filter((s) => byId.has(s.docId) && s.summary?.trim())
    .map((s) => ({ docId: s.docId, title: byId.get(s.docId)!.title, summary: s.summary.trim() }));
  if (!summaries.length) throw new Error('model returned no valid summaries');
  return summaries;
}

// ---- processes 2 & 4: [model_2 generate]~  context + documents* + summaries* -> candidate_specs*
export async function generateSpecs(
  ctx: RepairContext,
  docs: Doc[],
  summaries: Summary[],
  n = 3,
): Promise<Candidate[]> {
  const out = await callModel<{ candidates: { spec: string; rationale: string }[] }>({
    system: MODEL_2_SYSTEM,
    prompt: `${contextBlock(ctx)}

DOCUMENTATION SUMMARIES:\n${summaries.map((s) => `- [${s.docId}] ${s.title}: ${s.summary}`).join('\n')}

DOCUMENTATION SOURCES:\n${docs.map((d) => `[${d.id}] ${d.title} — ${d.url}`).join('\n')}

Write ${n} alternative, complete, valid Vega-Lite v5 specifications that satisfy the ${ctx.kind === 'intent' ? 'intent' : 'latest feedback while keeping the earlier requirements'}.
The alternatives must differ meaningfully (e.g. a different fix strategy, encoding, or presentation), but each must
keep the user's data source and field names exactly. Each spec is a JSON object serialised as a string and must include
"$schema": "https://vega.github.io/schema/vega-lite/v5.json". Give a one-sentence rationale for each, citing doc ids.`,
    schema: {
      type: 'object',
      properties: {
        candidates: {
          type: 'array',
          minItems: 1,
          maxItems: n,
          items: {
            type: 'object',
            properties: {
              spec: { type: 'string', description: 'Vega-Lite JSON as a string' },
              rationale: { type: 'string' },
            },
            required: ['spec', 'rationale'],
          },
        },
      },
      required: ['candidates'],
    },
  });
  const stamp = Date.now().toString(36);
  const candidates: Candidate[] = [];
  for (const [i, c] of (out.candidates ?? []).entries()) {
    const spec = normalizeSpec(c.spec);
    if (!spec) continue;
    candidates.push({ id: `${stamp}-${i + 1}`, spec, rationale: String(c.rationale ?? '').trim() });
  }
  if (!candidates.length) throw new Error('model returned no parsable Vega-Lite specifications');
  return candidates.slice(0, n);
}

/** Validate generative formal output: must parse as a JSON object; pretty-print it. */
export function normalizeSpec(text: unknown): string | null {
  if (typeof text !== 'string') {
    if (text && typeof text === 'object') return JSON.stringify(text, null, 2);
    return null;
  }
  const stripped = text.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try {
    const obj = JSON.parse(stripped);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    return JSON.stringify(obj, null, 2);
  } catch {
    return null;
  }
}

// ---- processes 3 & 4: [model_2 compose]~
// context + spec + view + annotation + feedback_text -> feedback_intent
export async function composeFeedbackIntent(input: {
  /** intent_1 (process 3) or historical_context_1 (process 4) */
  context: RepairContext;
  spec: string;
  /** PNG of the selected view with the annotation drawn on top */
  annotatedView: ModelImage | null;
  annotations: Annotation[];
  feedbackText: string;
  viewSize: { width: number; height: number };
}): Promise<string> {
  const ann = input.annotations.length
    ? input.annotations
        .map((a, i) => {
          const xs = a.points.map((p) => p.x);
          const ys = a.points.map((p) => p.y);
          const box = `x ${Math.round(Math.min(...xs))}-${Math.round(Math.max(...xs))}, y ${Math.round(Math.min(...ys))}-${Math.round(Math.max(...ys))}`;
          return `${i + 1}. ${a.kind} at ${box}${a.label ? ` labelled "${a.label}"` : ''}`;
        })
        .join('\n')
    : '(none)';
  const out = await callModel<{ feedbackIntent: string }>({
    system: MODEL_2_SYSTEM,
    images: input.annotatedView ? [input.annotatedView] : [],
    prompt: `${contextBlock(input.context)}

CURRENT SPEC (the chart the user selected):\n${input.spec}

The attached image is the rendered chart (${input.viewSize.width}x${input.viewSize.height} px) with the user's
annotations drawn in magenta on top of it.

ANNOTATIONS (pixel coordinates in the image, origin top-left):\n${ann}

USER FEEDBACK TEXT:\n${input.feedbackText || '(none)'}

Compose a precise revision instruction (the feedback intent) that resolves what each annotation refers to
in the chart (which mark, axis, legend, label or region) and combines it with the feedback text into concrete
changes to make to the current spec. Write prose in 2-6 sentences or a short list; do not write the spec.`,
    schema: {
      type: 'object',
      properties: { feedbackIntent: { type: 'string' } },
      required: ['feedbackIntent'],
    },
  });
  return requireText(out.feedbackIntent, 'feedback intent');
}

export type { HistoricalContext };
