// Model steps of process 2: [model select] and [model assign].
import { APPS, APP_BY_ID } from "../shared/catalog.js";
import { usageFrequency, area } from "../shared/optimizer.js";
import type { AppAssignment, AppRecommendation, InteractionLog, LayoutConstraints, Zone } from "../shared/types.js";
import { callModel } from "./model.js";

/**
 * [model select]: goal + recommendation_zones + interaction_logs + layout_constraints
 *   → recommended_apps_1 + relevance_scores_1
 */
export async function recommendApps(
  goal: string,
  zones: Zone[],
  logs: InteractionLog[],
  constraints: LayoutConstraints,
): Promise<AppRecommendation[]> {
  const allowed = APPS.filter((a) => !constraints.excludedApps.includes(a.id));
  const limit = Math.max(1, Math.min(constraints.maxApps, zones.length));
  const freq = usageFrequency(logs);
  const recentGoals = [...new Set(logs.filter((l) => l.goal).slice(-40).map((l) => `${l.goal} → ${l.appId}`))].slice(-15);
  const prompt = `Goal: "${goal}"

Available apps (id: name, category):
${allowed.map((a) => `- ${a.id}: ${a.name}, ${a.category}`).join("\n")}

The workspace has ${zones.length} zones: ${zones.map((z) => `${z.id} (${Math.round(area(z) * 100)}% of screen)`).join(", ")}.

Usage frequency from interaction logs (0..1):
${Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v.toFixed(2)}`).join("\n") || "- no history"}

Apps the user opened for past goals:
${recentGoals.map((g) => `- ${g}`).join("\n") || "- none"}

Layout constraints: at most ${limit} apps. Pinned apps that must be included: ${constraints.pinnedApps.join(", ") || "none"}.

Select the apps that best support the goal, ordered by relevance, and score each 0..1. Use the history to personalise when relevant.`;

  const out = await callModel<{ apps: AppRecommendation[] }>({
    system: "You are the app-recommendation component of a workspace layout assistant. You choose which applications a user needs open for their current goal. Reply only with the structured output.",
    prompt,
    schema: {
      type: "object",
      properties: {
        apps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              appId: { type: "string", enum: allowed.map((a) => a.id) },
              relevance: { type: "number", minimum: 0, maximum: 1 },
              reason: { type: "string" },
            },
            required: ["appId", "relevance", "reason"],
          },
        },
      },
      required: ["apps"],
    },
  });

  // Enforce layout_constraints where recommended_apps is produced.
  const seen = new Set<string>();
  let recs = (out.apps ?? [])
    .filter((r) => APP_BY_ID[r.appId] && !constraints.excludedApps.includes(r.appId) && !seen.has(r.appId) && seen.add(r.appId))
    .map((r) => ({ ...r, relevance: Math.max(0, Math.min(1, Number(r.relevance) || 0)) }));
  for (const p of constraints.pinnedApps) {
    if (!seen.has(p) && APP_BY_ID[p] && !constraints.excludedApps.includes(p)) {
      recs.unshift({ appId: p, relevance: 1, reason: "Pinned by layout constraints" });
      seen.add(p);
    }
  }
  const pinned = recs.filter((r) => constraints.pinnedApps.includes(r.appId));
  const rest = recs.filter((r) => !constraints.pinnedApps.includes(r.appId)).sort((a, b) => b.relevance - a.relevance);
  recs = [...pinned, ...rest].slice(0, limit);
  if (recs.length === 0) throw new Error("Model recommended no valid apps");
  return recs;
}

/** [model assign]: assignment_prompt_1 → app_assignments_1 */
export async function assignApps(assignmentPrompt: string, zones: Zone[], recs: AppRecommendation[]): Promise<AppAssignment[]> {
  const out = await callModel<{ assignments: AppAssignment[] }>({
    system: "You are the layout-assignment component of a workspace layout assistant. You solve a small assignment problem of apps to screen zones. Reply only with the structured output.",
    prompt: assignmentPrompt,
    schema: {
      type: "object",
      properties: {
        assignments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              appId: { type: "string", enum: recs.map((r) => r.appId) },
              zoneId: { type: "string", enum: zones.map((z) => z.id) },
              rationale: { type: "string" },
            },
            required: ["appId", "zoneId", "rationale"],
          },
        },
      },
      required: ["assignments"],
    },
  });
  // Shape validation only; semantic repair happens in [tool_3 execute].
  return (out.assignments ?? []).filter((a) => typeof a.appId === "string" && typeof a.zoneId === "string");
}
