// Model steps of the design. One function per [model op]; inputs are the representations in the
// preceding state, outputs are validated against the typed representations in shared/schemas.ts.
import { callModel } from "./llm.js";
import * as P from "./prompts.js";
import { DESIGN_GUIDANCE } from "./guidance.js";
import {
  AdditionSuggestions,
  CheckRewordings,
  ContextSuggestions,
  DeletionSuggestions,
  ExplainedRationales,
  QUALITY_DIMENSIONS,
  QualityClassification,
  QuestionnaireDraft,
  Rewordings,
  TopicAssignments,
  Topics,
  newId,
  questionCells,
  type AdditionSuggestion,
  type Cell,
  type CellRef,
  type CheckRewording,
  type DeletionSuggestion,
  type ProjectContext,
  type QualityCheckResult,
  type QualityChecks,
  type Questionnaire,
  type Rationale,
  type TopicAssignment,
} from "../shared/schemas.js";

export class StepError extends Error {
  status = 400;
}

function requireQuestion(q: Questionnaire, ref: CellRef): { cell: Cell; neighbors: Cell[] } {
  const section = q.sections.find((s) => s.id === ref.sectionId);
  const idx = section?.cells.findIndex((c) => c.id === ref.cellId) ?? -1;
  if (!section || idx < 0) throw new StepError("Selected question not found in questionnaire");
  const cell = section.cells[idx];
  if (cell.kind !== "question") throw new StepError("Selected cell is not a question");
  // neighbouring questions: up to two before and two after, across the whole questionnaire
  const all = questionCells(q);
  const pos = all.findIndex((x) => x.cell.id === cell.id);
  const neighbors = all.slice(Math.max(0, pos - 2), pos + 3).filter((x) => x.cell.id !== cell.id).map((x) => x.cell);
  return { cell, neighbors };
}

// ---------- process 1: [model_2 generate]~ context_suggestions ----------
export async function suggestContextDetail(ctx: ProjectContext, field: string, label: string): Promise<string[]> {
  if (!String(ctx[field as keyof ProjectContext] ?? "").trim())
    throw new StepError("Write a first answer before asking for suggestions");
  const out = await callModel({
    role: "model_2",
    step: "context_suggestions",
    system: P.SYSTEM_CONTEXT_COACH,
    prompt: P.contextSuggestionPrompt(ctx, field, label),
    schema: ContextSuggestions,
  });
  return out.suggestions;
}

// ---------- process 2: [tool_1 compose] -> [model_1 generate]~ questionnaire ----------
export async function generateQuestionnaire(ctx: ProjectContext): Promise<Questionnaire> {
  const draft_prompt = P.composeDraftPrompt(ctx, DESIGN_GUIDANCE);
  const draft = await callModel({
    role: "model_1",
    step: "questionnaire",
    system: P.SYSTEM_DRAFTER,
    prompt: draft_prompt,
    schema: QuestionnaireDraft,
  });
  // assign ids and normalise question fields
  return {
    title: draft.title,
    sections: draft.sections.map((s) => ({
      id: newId("s"),
      title: s.title,
      cells: s.cells.map((c) => ({
        id: newId("c"),
        kind: c.kind,
        text: c.text,
        ...(c.kind === "question"
          ? { format: c.format ?? "open", options: c.options ?? [], explanation: c.explanation ?? "" }
          : {}),
        timeEstimateSec: Math.round(c.timeEstimateSec ?? (c.kind === "question" ? 30 : 10)),
      })),
    })),
  };
}

// ---------- process 4: [model_2 generate]~ rewordings ----------
export async function rewordQuestion(ctx: ProjectContext, q: Questionnaire, target: CellRef): Promise<string[]> {
  const { cell, neighbors } = requireQuestion(q, target);
  const out = await callModel({
    role: "model_2",
    step: "rewordings",
    system: P.SYSTEM_REWORDER,
    prompt: P.rewordPrompt(ctx, cell, neighbors),
    schema: Rewordings,
  });
  return out.alternatives;
}

// ---------- process 5: [model_2 generate]~ custom_rewordings ----------
export async function customRewordQuestion(
  ctx: ProjectContext,
  q: Questionnaire,
  target: CellRef,
  request: string
): Promise<string[]> {
  if (!request.trim()) throw new StepError("Describe the change you want");
  const { cell, neighbors } = requireQuestion(q, target);
  const out = await callModel({
    role: "model_2",
    step: "custom_rewordings",
    system: P.SYSTEM_REWORDER,
    prompt: P.customRewordPrompt(ctx, cell, request, neighbors),
    schema: Rewordings,
  });
  return out.alternatives;
}

// ---------- process 6: [model_2 evaluate]~ (3 classifiers) -> [model_2 modify]~ rationales ----------
export async function checkQuality(q: Questionnaire, target: CellRef): Promise<QualityCheckResult> {
  const { cell } = requireQuestion(q, target);
  const results = await Promise.all(
    QUALITY_DIMENSIONS.map((dim) =>
      callModel({
        role: "model_2",
        step: `quality_check:${dim}`,
        system: P.SYSTEM_CLASSIFIER,
        prompt: P.classifyPrompt(dim, cell),
        schema: QualityClassification,
      }).then((r) => ({ dim, ...r }))
    )
  );
  const quality_checks = Object.fromEntries(results.map((r) => [r.dim, { flagged: r.flagged }])) as QualityChecks;
  const raw_rationales: Rationale[] = results.filter((r) => r.flagged).map((r) => ({ dimension: r.dim, text: r.rationale }));

  let rationales: Rationale[] = [];
  if (raw_rationales.length) {
    const explained = await callModel({
      role: "model_2",
      step: "rationales",
      system: P.SYSTEM_EXPLAINER,
      prompt: P.explainPrompt(cell.text, raw_rationales),
      schema: ExplainedRationales,
    });
    // keep exactly one explanation per flagged dimension; fall back to the raw rationale
    rationales = raw_rationales.map((r) => ({
      dimension: r.dimension,
      text: explained.explanations.find((e) => e.dimension === r.dimension)?.explanation ?? r.text,
    }));
  }
  return { target, questionText: cell.text, quality_checks, raw_rationales, rationales };
}

// ---------- process 7: [model_1 generate]~ check_rewordings ----------
export async function improveQuestion(
  q: Questionnaire,
  target: CellRef,
  rationales: Rationale[]
): Promise<CheckRewording[]> {
  const { cell } = requireQuestion(q, target);
  if (!rationales.length) throw new StepError("No flagged issues to address");
  const flagged = new Set(rationales.map((r) => r.dimension));
  const out = await callModel({
    role: "model_1",
    step: "check_rewordings",
    system: P.SYSTEM_REWORDER,
    prompt: P.improvePrompt(cell.text, cell.format, rationales),
    schema: CheckRewordings,
  });
  return out.alternatives.map((a) => ({ ...a, addresses: a.addresses.filter((d) => flagged.has(d)) }));
}

// ---------- process 8: [model_1 generate]~ topics ----------
export async function identifyTopics(ctx: ProjectContext): Promise<string[]> {
  const out = await callModel({
    role: "model_1",
    step: "topics",
    system: P.SYSTEM_TOPICS,
    prompt: P.topicsPrompt(ctx),
    schema: Topics,
  });
  return [...new Set(out.topics.map((t) => t.trim()).filter(Boolean))];
}

// ---------- process 8: [model_1 assign] topic_assignments ----------
export async function assignTopics(q: Questionnaire, topics: string[]): Promise<TopicAssignment[]> {
  if (!topics.length) throw new StepError("Add at least one topic first");
  const questions = questionCells(q);
  if (!questions.length) return [];
  const out = await callModel({
    role: "model_1",
    step: "topic_assignments",
    system: P.SYSTEM_TOPICS,
    prompt: P.assignPrompt(q, topics),
    schema: TopicAssignments,
  });
  // enforce: exactly one entry per existing question, topics restricted to the known set
  const lower = new Map(topics.map((t) => [t.toLowerCase(), t]));
  return questions.map(({ cell }) => {
    const a = out.assignments.find((x) => x.cellId === cell.id);
    const ts = (a?.topics ?? []).map((t) => lower.get(t.trim().toLowerCase())).filter((t): t is string => !!t);
    return { cellId: cell.id, topics: [...new Set(ts)] };
  });
}

function topicQuestions(q: Questionnaire, assignments: TopicAssignment[], topic: string): Cell[] {
  const ids = new Set(assignments.filter((a) => a.topics.includes(topic)).map((a) => a.cellId));
  return questionCells(q).filter((x) => ids.has(x.cell.id)).map((x) => x.cell);
}

// ---------- process 10: [model_1 generate]~ addition_suggestions ----------
export async function suggestAdditions(
  ctx: ProjectContext,
  q: Questionnaire,
  assignments: TopicAssignment[],
  topic: string
): Promise<AdditionSuggestion[]> {
  if (!q.sections.length) throw new StepError("Add a section first");
  const out = await callModel({
    role: "model_1",
    step: "addition_suggestions",
    system: P.SYSTEM_DRAFTER,
    prompt: P.additionPrompt(ctx, q, topic, topicQuestions(q, assignments, topic)),
    schema: AdditionSuggestions,
  });
  const sectionIds = new Set(q.sections.map((s) => s.id));
  return out.suggestions.map((s) => ({
    ...s,
    options: s.options ?? [],
    timeEstimateSec: Math.round(s.timeEstimateSec),
    sectionId: sectionIds.has(s.sectionId) ? s.sectionId : q.sections[q.sections.length - 1].id,
  }));
}

// ---------- process 11: [model_1 evaluate]~ deletion_suggestions ----------
export async function suggestDeletions(
  ctx: ProjectContext,
  q: Questionnaire,
  assignments: TopicAssignment[],
  topic: string
): Promise<DeletionSuggestion[]> {
  const inTopic = topicQuestions(q, assignments, topic);
  if (inTopic.length < 2) throw new StepError("Deletion suggestions need a topic with at least two questions");
  const out = await callModel({
    role: "model_1",
    step: "deletion_suggestions",
    system: P.SYSTEM_DRAFTER,
    prompt: P.deletionPrompt(ctx, q, topic, inTopic),
    schema: DeletionSuggestions,
  });
  const byId = new Map(inTopic.map((c) => [c.id, c]));
  const seen = new Set<string>();
  return out.suggestions
    .filter((s) => byId.has(s.cellId) && !seen.has(s.cellId) && seen.add(s.cellId))
    .slice(0, inTopic.length - 1)
    .map((s) => ({ ...s, timeSavedSec: byId.get(s.cellId)!.timeEstimateSec ?? Math.round(s.timeSavedSec) }));
}
