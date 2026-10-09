// Process 5: (r2)* + (r3)* + (r6) + (r10)* -> [tool_3 compose] -> (r18)* -> [model_1 evaluate]~ -> (r19)*
//   -> [model_1 evaluate]~ -> (r20)* -> [tool_3 select] -> (r21)* -> [model_1 generate]~ -> (r22)
//   -> [model_1 assign] -> (r22) + (r23)* -> [tool_3 compose] -> (r24 instruction record)*
import { newId, withTopics } from "../shared/slices";
import {
  FAILURE_CATEGORIES,
  type CritiqueReview,
  type Example,
  type FailureCategory,
  type Group,
  type GroupCritique,
  type InsightState,
  type ResultRow,
  type RunOutput,
  type SliceSpec,
  type TopicState,
} from "../shared/types";
import { callModel, callModelJson, chunk, pool } from "./llm";
import { getState, job, setState } from "./store";

/** [tool_3 compose]: group rows by topic × configuration (r18). */
export function composeGroups_tool3(examples: Example[], outputs: RunOutput[], table: ResultRow[], topics: TopicState | null): Group[] {
  const rows = withTopics(table, topics);
  const outIds = new Set(outputs.map((o) => o.id));
  const exIds = new Set(examples.map((e) => e.id));
  const map = new Map<string, Group>();
  for (const r of rows) {
    if (!outIds.has(r.id) || !exIds.has(r.exampleId)) continue;
    const topic = r.topic ?? "All inputs";
    const key = `${topic}||${r.configName}`;
    if (!map.has(key)) map.set(key, { id: `grp_${map.size + 1}`, topic, configName: r.configName, rowIds: [] });
    map.get(key)!.rowIds.push(r.id);
  }
  return [...map.values()];
}

function groupBlock(g: Group, rows: Map<string, ResultRow>) {
  return (
    `## group ${g.id} — topic "${g.topic}", configuration "${g.configName}"\n` +
    g.rowIds
      .map((id) => rows.get(id)!)
      .map((r) => `- INPUT: ${r.input}\n  OUTPUT: ${r.output.length > 2000 ? r.output.slice(0, 2000) + " [clipped for length by the analysis tool]" : r.output}\n  VERDICT: ${r.verdict} — ${r.rationale}`)
      .join("\n")
  );
}

/** [model_1 evaluate]~ (first): critique each group (r19). */
export async function evaluateGroups_model1(groups: Group[], table: ResultRow[]): Promise<GroupCritique[]> {
  const rows = new Map(table.map((r) => [r.id, r]));
  const res = await pool(chunk(groups, 4), 3, async (batch) => {
    const ids = batch.map((g) => g.id);
    return callModelJson(
      {
        role: "model_1",
        system: "You are an expert reviewer analysing groups of AI assistant outputs for systematic weaknesses. Reply with JSON only.",
        prompt:
          `For each group, score overall quality 1-5 (5 = excellent) and list systematic issues shared across the group (empty list if none).\n` +
          `Return JSON: [{"groupId": string, "score": number, "issues": string[]}].\n\n` +
          batch.map((g) => groupBlock(g, rows)).join("\n\n"),
      },
      (v) => {
        if (!Array.isArray(v)) throw new Error("expected array");
        const arr = (v as GroupCritique[]).filter((x) => ids.includes(x.groupId));
        if (arr.length !== ids.length) throw new Error("one critique per group required");
        return arr.map((x) => ({
          groupId: x.groupId,
          score: Math.max(1, Math.min(5, Number(x.score) || 1)),
          issues: Array.isArray(x.issues) ? x.issues.map(String) : [],
        }));
      },
    );
  });
  return res.flat();
}

/** [model_1 evaluate]~ (second): verify each critique against the evidence (r20). */
export async function reviewCritiques_model1(groups: Group[], critiques: GroupCritique[], table: ResultRow[]): Promise<CritiqueReview[]> {
  const rows = new Map(table.map((r) => [r.id, r]));
  const crit = new Map(critiques.map((c) => [c.groupId, c]));
  const res = await pool(chunk(groups, 4), 3, async (batch) => {
    const ids = batch.map((g) => g.id);
    return callModelJson(
      {
        role: "model_1",
        system: "You audit critiques of AI outputs. Check each critique against the evidence and reject unsupported claims. Reply with JSON only.",
        prompt:
          `For each group, decide whether the critique is supported by the outputs (confirmed), and rate the severity of the confirmed problems 1-5 (5 = most severe, 1 = none/trivial).\n` +
          `Return JSON: [{"groupId": string, "confirmed": boolean, "severity": number, "reason": string}].\n\n` +
          batch
            .map((g) => `${groupBlock(g, rows)}\nCRITIQUE: score ${crit.get(g.id)?.score}; issues: ${JSON.stringify(crit.get(g.id)?.issues ?? [])}`)
            .join("\n\n"),
      },
      (v) => {
        if (!Array.isArray(v)) throw new Error("expected array");
        const arr = (v as CritiqueReview[]).filter((x) => ids.includes(x.groupId));
        if (arr.length !== ids.length) throw new Error("one review per group required");
        return arr.map((x) => ({
          groupId: x.groupId,
          confirmed: Boolean(x.confirmed),
          severity: Math.max(1, Math.min(5, Number(x.severity) || 1)),
          reason: String(x.reason ?? ""),
        }));
      },
    );
  });
  return res.flat();
}

/** [tool_3 select]: confirmed groups with severity ≥ 3, ranked, top 5 (r21). Falls back to confirmed severity ≥ 2. */
export function selectProblemGroups_tool3(critiques: GroupCritique[], reviews: CritiqueReview[]): string[] {
  const score = new Map(critiques.map((c) => [c.groupId, c.score]));
  const sel = reviews
    .filter((r) => r.confirmed && r.severity >= 3)
    .sort((a, b) => b.severity - a.severity || (score.get(a.groupId) ?? 5) - (score.get(b.groupId) ?? 5))
    .slice(0, 5)
    .map((r) => r.groupId);
  if (sel.length) return sel;
  return reviews
    .filter((r) => r.confirmed && r.severity >= 2)
    .sort((a, b) => b.severity - a.severity || (score.get(a.groupId) ?? 5) - (score.get(b.groupId) ?? 5))
    .slice(0, 3)
    .map((r) => r.groupId);
}

/** [model_1 generate]~: an insight summary across the selected groups (r22). */
export async function generateInsight_model1(selected: Group[], critiques: GroupCritique[], reviews: CritiqueReview[]): Promise<string> {
  if (!selected.length) return "No confirmed problem groups were found: the judged outputs look consistently good.";
  const crit = new Map(critiques.map((c) => [c.groupId, c]));
  const rev = new Map(reviews.map((r) => [r.groupId, r]));
  const text = await callModel({
    role: "model_1",
    system: "You write concise error-analysis findings for people evaluating LLM prompts.",
    prompt:
      `Write a short findings report (at most 150 words, plain prose, no headings) summarising the failure patterns across these problem groups, ` +
      `comparing configurations where relevant, and referring to groups by topic and configuration.\n\n` +
      selected
        .map(
          (g) =>
            `- ${g.id}: topic "${g.topic}", configuration "${g.configName}", score ${crit.get(g.id)?.score}, severity ${rev.get(g.id)?.severity}; issues: ${crit
              .get(g.id)
              ?.issues.join("; ")}; auditor: ${rev.get(g.id)?.reason}`,
        )
        .join("\n"),
  });
  return text.trim();
}

/** [model_1 assign]: one failure category per selected group (r23), from a fixed set. */
export async function assignCategories_model1(
  summary: string,
  selected: Group[],
  critiques: GroupCritique[],
): Promise<Record<string, FailureCategory>> {
  if (!selected.length) return {};
  const crit = new Map(critiques.map((c) => [c.groupId, c]));
  const ids = selected.map((g) => g.id);
  return callModelJson(
    {
      role: "model_1",
      system: "You classify failure patterns of LLM outputs. Reply with JSON only.",
      prompt:
        `Assign each group exactly one category from: ${FAILURE_CATEGORIES.join(", ")}.\n` +
        `Return JSON: {"<groupId>": "<category>", ...}.\n\nFINDINGS:\n${summary}\n\nGROUPS:\n` +
        selected.map((g) => `- ${g.id} (${g.topic} / ${g.configName}): ${crit.get(g.id)?.issues.join("; ")}`).join("\n"),
    },
    (v) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("expected object");
      const out: Record<string, FailureCategory> = {};
      for (const id of ids) {
        const c = (v as Record<string, string>)[id];
        if (!(FAILURE_CATEGORIES as readonly string[]).includes(c)) throw new Error(`invalid category for ${id}: ${c}`);
        out[id] = c as FailureCategory;
      }
      return out;
    },
  );
}

/** [tool_3 compose]: suggested slice definitions from the selected groups (r24). */
export function composeSuggestedSlices_tool3(
  selected: Group[],
  categories: Record<string, FailureCategory>,
  critiques: GroupCritique[],
): SliceSpec[] {
  const crit = new Map(critiques.map((c) => [c.groupId, c]));
  return selected.flatMap((g) => [
    {
      id: newId("sugg"),
      name: `${g.topic} · ${g.configName} (${categories[g.id] ?? "other"})`,
      filters: [
        { field: "topic" as const, op: "eq" as const, value: g.topic },
        { field: "configName" as const, op: "eq" as const, value: g.configName },
      ],
      source: "insight" as const,
      category: categories[g.id],
      note: crit.get(g.id)?.issues.join("; "),
    },
    {
      id: newId("sugg"),
      name: `${g.topic} (all configs)`,
      filters: [{ field: "topic" as const, op: "eq" as const, value: g.topic }],
      source: "insight" as const,
      category: categories[g.id],
      note: "Compare configurations on this topic.",
    },
  ]).filter((s, i, arr) => arr.findIndex((t) => t.name === s.name) === i);
}

export async function runProcess5() {
  const j = job("process5");
  try {
    const s = getState();
    const table = withTopics(s.table, s.topics);
    j.step("tool_3 compose: grouping rows", 0.05);
    const groups = composeGroups_tool3(s.examples, s.outputs, table, s.topics);
    const partial: InsightState = { groups, critiques: [], reviews: [], selected: [], summary: "", categories: {}, suggestions: [] };
    setState({ insights: partial });
    j.step("model_1 evaluate: critiquing groups", 0.1);
    const critiques = await evaluateGroups_model1(groups, table);
    j.step("model_1 evaluate: auditing critiques", 0.4);
    const reviews = await reviewCritiques_model1(groups, critiques, table);
    j.step("tool_3 select: picking problem groups", 0.65);
    const selected = selectProblemGroups_tool3(critiques, reviews);
    const selGroups = groups.filter((g) => selected.includes(g.id));
    j.step("model_1 generate: writing findings", 0.7);
    const summary = await generateInsight_model1(selGroups, critiques, reviews);
    j.step("model_1 assign: categorising failures", 0.85);
    const categories = await assignCategories_model1(summary, selGroups, critiques);
    j.step("tool_3 compose: suggesting slices", 0.95);
    const suggestions = composeSuggestedSlices_tool3(selGroups, categories, critiques);
    setState({ insights: { groups, critiques, reviews, selected, summary, categories, suggestions } });
    j.done();
  } catch (e) {
    j.fail(e);
  }
}
