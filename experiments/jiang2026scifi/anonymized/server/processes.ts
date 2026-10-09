// [model …] steps of processes 2–4. One prompt per operation, built only from the representations
// in the preceding state of the design.
import { callModel, type ModelRole } from "./llm";
import {
  CodeCandidateListSchema,
  CodeEvaluationSchema,
  DataFacetsSchema,
  SuggestionListSchema,
  TermListSchema,
  type CodeCandidate,
  type CodeEvaluation,
  type ConceptSpec,
  type DataEvidence,
  type DataFacets,
  type DataRequest,
  type KnowledgeRequest,
  type NodeContext,
  type OperationalizeRequest,
  type Suggestion,
} from "../src/shared/types";

/** model_1: the analyst that extracts, expands and generates. */
export const MODEL_1: ModelRole = {
  name: "model_1",
  system:
    "You are a careful data analyst helping a user build a concept map (a hierarchy of concepts) that describes a tabular dataset, and turn concepts into computable features.",
  model: process.env.SYSTEMX_MODEL_1,
};

/** model_2: an independent reviewer with its own configuration. */
export const MODEL_2: ModelRole = {
  name: "model_2",
  system:
    "You are a strict, independent code reviewer. You judge candidate feature-computation functions for correctness against the given data schema and for fidelity to the concept they are meant to measure. You never write new code.",
  model: process.env.SYSTEMX_MODEL_2,
};

const j = (x: unknown) => JSON.stringify(x, null, 2);

const relation = (kind: "children" | "siblings", ctx: NodeContext) =>
  kind === "children"
    ? `sub-concepts (children) of "${ctx.node.label}"`
    : `sibling concepts of "${ctx.node.label}" (other children of "${ctx.path[ctx.path.length - 2] ?? "the root"}")`;

// ---------- Process 2 ----------

/** [model_1 extract]: r5_1 + r6_1 + r4_1 → r7_1 */
export function extractDataFacets(ctx: NodeContext, evidence: DataEvidence, req: DataRequest): Promise<DataFacets> {
  return callModel(
    MODEL_1,
    `Concept context (r5):\n${j(ctx)}\n\nDataset evidence matched to this concept (r6):\n${j(evidence)}\n\nRequest (r4):\n${j(req)}\n\n` +
      `Extract the distinct facets of the data that are relevant to ${relation(req.kind, ctx)}. ` +
      `Each facet must be grounded in the evidence: name the columns it relies on (only column names from the evidence) and quote the values or statistics that support it.\n` +
      `Return {"facets":[{"name":string,"evidence":string,"columns":[string]}]} with 3-8 facets.`,
    DataFacetsSchema,
  ).then((f) => {
    const valid = new Set(evidence.matchedColumns.map((c) => c.name));
    return { facets: f.facets.map((x) => ({ ...x, columns: x.columns.filter((c) => valid.has(c)) })) };
  });
}

/** [model_1 generate]~: r7_1 + r4_1 → r8_1* */
export async function generateDataSuggestions(
  facets: DataFacets,
  req: DataRequest,
  ctx: NodeContext,
  datasetColumns: string[],
): Promise<Suggestion[]> {
  // ctx is used only to enforce constraints (no duplicate labels), not in the prompt.
  const out = await callModel(
    MODEL_1,
    `Data facets (r7):\n${j(facets)}\n\nRequest (r4):\n${j(req)}\n\n` +
      `Propose exactly ${req.count} new concepts to add to the concept map as ${req.kind}. Each concept must be supported by one or more facets; list the dataset columns it is linked to.` +
      (req.note ? ` Also follow this note from the user: ${req.note}` : "") +
      `\nReturn {"suggestions":[{"label":string (2-5 words),"description":string (one sentence),"columns":[string],"rationale":string}]}.`,
    SuggestionListSchema,
  );
  return enforceSuggestions(out.suggestions, ctx, req.count, new Set(datasetColumns));
}

// ---------- Process 3 ----------

/** [model_1 extract]: r5_2 + r9_1 → r10_1* */
export async function extractKeywords(ctx: NodeContext, req: KnowledgeRequest): Promise<string[]> {
  const out = await callModel(
    MODEL_1,
    `Concept context (r5):\n${j(ctx)}\n\nRequest (r9):\n${j(req)}\n\n` +
      `Extract 3-8 key terms that capture what "${ctx.node.label}" means in this context (use its path, description and neighbours).` +
      `\nReturn {"terms":[string]}.`,
    TermListSchema,
  );
  return dedupe(out.terms);
}

/** [model_1 expand]~: r10_1* + r9_1 → r11_1* */
export async function expandKeywords(terms: string[], req: KnowledgeRequest): Promise<string[]> {
  const out = await callModel(
    MODEL_1,
    `Key terms (r10):\n${j(terms)}\n\nRequest (r9):\n${j(req)}\n\n` +
      `Expand these key terms with related terms from domain knowledge: synonyms, sub-types, dimensions, measurable indicators and adjacent ideas` +
      (req.perspective ? `, taking the perspective: ${req.perspective}` : "") +
      `. Give 8-20 terms.\nReturn {"terms":[string]}.`,
    TermListSchema,
  );
  return dedupe(out.terms);
}

/** [model_1 generate]~: r11_1* + r9_1 → r12_1* */
export async function generateKnowledgeSuggestions(
  expanded: string[],
  req: KnowledgeRequest,
  ctx: NodeContext,
): Promise<Suggestion[]> {
  const out = await callModel(
    MODEL_1,
    `Expanded terms (r11):\n${j(expanded)}\n\nRequest (r9):\n${j(req)}\n\n` +
      `Using these terms, propose exactly ${req.count} distinct concepts to add to a concept map as ${req.kind}` +
      (req.perspective ? `, from the perspective: ${req.perspective}` : "") +
      `. Concepts should be mutually distinct and at the same level of abstraction.` +
      `\nReturn {"suggestions":[{"label":string (2-5 words),"description":string (one sentence),"columns":[],"rationale":string}]}.`,
    SuggestionListSchema,
  );
  return enforceSuggestions(out.suggestions, ctx, req.count, new Set());
}

// ---------- Process 4 ----------

/** [model_1 generate]~: r15_1 + r14_1 → r16_1* (the loop regenerates from the same r15_1 + r14_1) */
export async function generateCodeCandidates(
  spec: ConceptSpec,
  req: OperationalizeRequest,
): Promise<CodeCandidate[]> {
  const out = await callModel(
    MODEL_1,
    `Concept specification (r15):\n${j(spec)}\n\nRequest (r14):\n${j(req)}\n\n` +
      `Write ${req.candidates} alternative JavaScript function BODIES that compute the concept "${spec.label}" for a single dataset row. ` +
      `The body receives one variable \`row\`, an object keyed by column name; numeric-looking values are already numbers, others are strings. ` +
      `Use only the columns listed in the specification. Return a ${req.outputType}${req.outputType === "category" ? " (a short string label)" : ""}; return null when it cannot be computed. ` +
      `No imports, no I/O, no globals except Math/Number/String. Candidates should take genuinely different approaches.` +
      (req.goal ? `\nGoal from the user: ${req.goal}` : "") +
      `\nReturn {"candidates":[{"title":string,"approach":string,"code":string}]}.`,
    CodeCandidateListSchema,
  );
  return out.candidates.slice(0, req.candidates);
}

/** [model_2 evaluate]~: r15_1 + r14_1 + r16_1* → r17_1 */
export async function evaluateCodeCandidates(
  spec: ConceptSpec,
  req: OperationalizeRequest,
  candidates: CodeCandidate[],
): Promise<CodeEvaluation> {
  const ev = await callModel(
    MODEL_2,
    `Concept specification (r15):\n${j(spec)}\n\nRequest (r14):\n${j(req)}\n\nCandidates (r16), indexed from 0:\n${j(candidates.map((c, index) => ({ index, ...c })))}\n\n` +
      `Score every candidate 0-10 on validity (will it run on these columns and return a ${req.outputType}?) and fidelity (does it really measure "${spec.label}"?). Pick the best index.` +
      `\nReturn {"scores":[{"index":number,"validity":number,"fidelity":number,"comment":string}],"bestIndex":number}.`,
    CodeEvaluationSchema,
  );
  if (ev.bestIndex >= candidates.length) {
    const best = [...ev.scores].sort((a, b) => b.validity + b.fidelity - (a.validity + a.fidelity))[0];
    ev.bestIndex = best && best.index < candidates.length ? best.index : 0;
  }
  ev.scores = ev.scores.filter((s) => s.index < candidates.length);
  return ev;
}

// ---------- helpers: constraints enforced where representations are produced ----------

function dedupe(xs: string[]): string[] {
  const seen = new Set<string>();
  return xs.map((x) => x.trim()).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

function enforceSuggestions(s: Suggestion[], ctx: NodeContext, count: number, validColumns: Set<string>): Suggestion[] {
  const existing = new Set([ctx.node.label, ...ctx.children, ...ctx.siblings].map((x) => x.toLowerCase()));
  const out: Suggestion[] = [];
  for (const x of s) {
    const key = x.label.trim().toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    out.push({ ...x, label: x.label.trim(), columns: x.columns.filter((c) => validColumns.has(c)) });
  }
  return out.slice(0, count);
}
