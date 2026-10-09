// One function per model operation in design.json. Each prompt is built only from the
// representations in the state preceding that operation.
import { callModel } from "./llm";
import {
  Criterion, Draft, Element, Fact, FinalScore, GroundingCheck, Guideline, Insight, Revision, Score, itemsOf,
} from "../shared/schemas";
import { cleanScores, keepKnown, missingPairs, uniqueIds } from "../shared/integrity";

const j = (label: string, v: unknown) => `### ${label}\n${JSON.stringify(v, null, 2)}\n`;
const t = (label: string, v: string) => `### ${label}\n${v.trim() || "(none given)"}\n`;
const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));

// ---- step 1: [model_1 extract]  r1 + r2 + r3* → r4*
export async function extractElements(a: { imagePath: string; task: string; guidelines: Guideline[] }) {
  const out = await callModel({
    role: "model_1",
    imagePath: a.imagePath,
    schema: itemsOf(Element),
    prompt:
      t("Task (purpose and audience)", a.task) +
      j("Guidelines", a.guidelines) +
      `\nExtract the visual elements of the image that matter for this task (e.g. title, axes, legend, data series, ` +
      `objects, people, text regions, UI components). For each give a short id (e1, e2, …), a name, a kind ` +
      `(one or two words) and concise details of what is visible (values, colours, positions, labels). ` +
      `Return 4–15 elements.`,
  });
  return uniqueIds(out.items, "e");
}

// ---- step 3: [model_1 extract]  r1 + r2 + r4* → r5*
export async function extractFacts(a: { imagePath: string; task: string; elements: Element[] }) {
  const out = await callModel({
    role: "model_1",
    imagePath: a.imagePath,
    schema: itemsOf(Fact),
    prompt:
      t("Task", a.task) +
      j("Elements (reviewed by the user)", a.elements) +
      `\nExtract atomic, verifiable facts that can be read directly from the image (values, comparisons, ` +
      `counts, positions, text). Each fact gets an id (f1, f2, …), one-sentence statement, and the ids of ` +
      `the elements it is about. Return 5–20 facts. Treat the user's element list as authoritative.`,
  });
  const known = ids(a.elements);
  return uniqueIds(out.items, "f").map((f) => ({ ...f, element_ids: keepKnown(f.element_ids, known) }));
}

// ---- step 5: [model_1 generate]~  r1 + r2 + r4* + r5* → r6*
export async function generateInsights(a: { imagePath: string; task: string; elements: Element[]; facts: Fact[] }) {
  const out = await callModel({
    role: "model_1",
    imagePath: a.imagePath,
    schema: itemsOf(Insight),
    prompt:
      t("Task", a.task) +
      j("Elements", a.elements) +
      j("Facts (reviewed by the user)", a.facts) +
      `\nGenerate insights: higher-level takeaways (trends, comparisons, anomalies, purpose, implications) that ` +
      `the audience of the task would care about. Every insight must be supported by the listed facts; give their ` +
      `ids in fact_ids. Rate importance high/medium/low. Ids i1, i2, …. Return 3–10 insights.`,
  });
  const known = ids(a.facts);
  return uniqueIds(out.items, "i")
    .map((x) => ({ ...x, fact_ids: keepKnown(x.fact_ids, known) }))
    .filter((x) => x.fact_ids.length > 0 || a.facts.length === 0);
}

// ---- step 7: [model_1 compose]~  r1 + r2 + r4* + r5* + r6* → r7*
export async function composeDrafts(a: {
  imagePath: string; task: string; elements: Element[]; facts: Fact[]; insights: Insight[];
}) {
  const out = await callModel({
    role: "model_1",
    imagePath: a.imagePath,
    schema: itemsOf(Draft),
    prompt:
      t("Task", a.task) +
      j("Elements", a.elements) +
      j("Facts", a.facts) +
      j("Insights (reviewed by the user)", a.insights) +
      `\nCompose 3 alternative descriptions of the image for the task, each with a different approach ` +
      `(e.g. brief, structured, narrative). Each draft has id (d1, d2, d3), a short title naming the approach, ` +
      `the description text, and insight_ids of the insights it uses. Use only the facts listed.`,
  });
  const known = ids(a.insights);
  return uniqueIds(out.items, "d").map((d) => ({ ...d, insight_ids: keepKnown(d.insight_ids, known) }));
}

// ---- step 10: [model_2 compose]~  r1 + r2 + r6* + r7* + r3* + r8 → r9*
export async function composeCriteria(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; guidelines: Guideline[]; evalGoal: string;
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(Criterion),
    prompt:
      t("Task", a.task) +
      j("Guidelines", a.guidelines) +
      t("Evaluation goal", a.evalGoal) +
      j("Insights", a.insights) +
      j("Drafts to be evaluated later", a.drafts) +
      `\nCompose 3–7 evaluation criteria for judging the drafts, derived from the guidelines and the evaluation ` +
      `goal. Each criterion has id (c1, c2, …), a short name, a description of what a 5 vs a 1 looks like ` +
      `on a 1–5 scale, and guideline_ids of guidelines it operationalises. Do not score the drafts yet.`,
  });
  const known = ids(a.guidelines);
  return uniqueIds(out.items, "c").map((c) => ({ ...c, guideline_ids: keepKnown(c.guideline_ids, known) }));
}

// ---- step 12: [model_2 modify]~  r1 + r2 + r6* + r7* + r9* + r10 → r9*   (loop)
export async function refineCriteria(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; criteria: Criterion[]; feedback: string;
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(Criterion),
    prompt:
      t("Task", a.task) +
      j("Insights", a.insights) +
      j("Drafts", a.drafts) +
      j("Current criteria", a.criteria) +
      t("User feedback on the criteria", a.feedback) +
      `\nModify the criteria according to the feedback. Keep ids of criteria you keep, give new ones new ids, ` +
      `keep guideline_ids unchanged unless the feedback says otherwise. Return the full updated list.`,
  });
  const knownGuidelines = new Set(a.criteria.flatMap((c) => c.guideline_ids));
  return uniqueIds(out.items, "c").map((c) => ({ ...c, guideline_ids: keepKnown(c.guideline_ids, knownGuidelines) }));
}

// ---- step 13: [model_2 evaluate]~  r1 + r2 + r6* + r7* + r9* → r11*
export async function evaluateDrafts(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; criteria: Criterion[];
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(Score),
    prompt:
      t("Task", a.task) +
      j("Insights", a.insights) +
      j("Drafts", a.drafts) +
      j("Criteria (1–5 scale)", a.criteria) +
      `\nScore every draft on every criterion: one record per (draft_id, criterion_id) pair, integer score 1–5, ` +
      `and a one- or two-sentence rationale citing the draft. Check against the image itself.`,
  });
  const scores = cleanScores(out.items, ids(a.drafts), ids(a.criteria));
  const missing = missingPairs(scores, a.drafts, a.criteria);
  if (missing.length) throw new Error(`Evaluation incomplete, missing pairs: ${missing.join(", ")}. Try again.`);
  return scores;
}

// ---- step 15: [model_2 evaluate]~  r1 + r2 + r6* + r7* + r9* + r11* → r12*
export async function checkGrounding(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; criteria: Criterion[]; scores: Score[];
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(GroundingCheck),
    prompt:
      t("Task", a.task) +
      j("Insights", a.insights) +
      j("Drafts", a.drafts) +
      j("Criteria", a.criteria) +
      j("Criterion scores (reviewed by the user)", a.scores) +
      `\nCheck grounding: split each draft into its factual claims and judge each against the image. ` +
      `verdict is supported, unsupported, or uncertain, with a short note on what the image shows. ` +
      `Pay special attention to claims behind low scores.`,
  });
  const known = ids(a.drafts);
  return out.items.filter((g) => known.has(g.draft_id));
}

// ---- step 17: [model_2 compose]~  r1 + r2 + r6* + r7* + r9* + r11* + r12* → r13*
export async function composeRevisions(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; criteria: Criterion[];
  scores: Score[]; groundingChecks: GroundingCheck[];
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(Revision),
    prompt:
      t("Task", a.task) +
      j("Insights", a.insights) +
      j("Drafts", a.drafts) +
      j("Criteria", a.criteria) +
      j("Scores (reviewed by the user)", a.scores) +
      j("Grounding checks (reviewed by the user)", a.groundingChecks) +
      `\nCompose one revised version of each draft that fixes the low-scoring criteria and removes or corrects ` +
      `unsupported claims. id r<n>, source_draft_id = the draft's id, keep the title, and summarise the changes.`,
  });
  const known = ids(a.drafts);
  return uniqueIds(out.items.filter((r) => known.has(r.source_draft_id)), "r");
}

// ---- step 18: [model_2 generate]~  r1 + r2 + r6* + r7* + r9* + r11* + r12* + r13* → r14*
export async function finalReport(a: {
  imagePath: string; task: string; insights: Insight[]; drafts: Draft[]; criteria: Criterion[];
  scores: Score[]; groundingChecks: GroundingCheck[]; revisions: Revision[];
}) {
  const out = await callModel({
    role: "model_2",
    imagePath: a.imagePath,
    schema: itemsOf(FinalScore),
    prompt:
      t("Task", a.task) +
      j("Insights", a.insights) +
      j("Original drafts", a.drafts) +
      j("Criteria", a.criteria) +
      j("Original scores", a.scores) +
      j("Grounding checks", a.groundingChecks) +
      j("Revised drafts", a.revisions) +
      `\nGenerate the final scorecard for the REVISED drafts: one record per (revised draft id, criterion id), ` +
      `with draft_id = the revision id (r…), draft_title, integer score 1–5, and a rationale that notes what ` +
      `changed relative to the original score.`,
  });
  const revs = a.revisions.map((r) => ({ id: r.id }));
  const scores = cleanScores(out.items, ids(revs), ids(a.criteria)).map((s) => ({
    ...s,
    draft_title: a.revisions.find((r) => r.id === s.draft_id)?.title ?? s.draft_title,
  }));
  const missing = missingPairs(scores, revs, a.criteria);
  if (missing.length) throw new Error(`Final report incomplete, missing pairs: ${missing.join(", ")}. Try again.`);
  return scores;
}
