// tool_3: deterministic layout optimizer (evaluate, compose, execute) + template→zone helper.
import { APP_BY_ID } from "./catalog.js";
import type {
  AppAssignment,
  AppRecommendation,
  CostMatrix,
  InteractionLog,
  LayoutConstraints,
  Rect,
  Zone,
  ZoneTemplate,
} from "./types.js";

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
let zoneCounter = 0;
export const newZoneId = (prefix = "z") => `${prefix}${++zoneCounter}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * human specify (P2/P4) starting point: turn the selected templates into concrete zones.
 * Several selected templates are composed side by side, each getting an equal-width
 * vertical slice of the screen, so the user can e.g. combine "Two columns" with "Rows".
 */
export function templatesToZones(templates: ZoneTemplate[], prefix = "z"): Zone[] {
  if (templates.length === 0) return [];
  const slice = 1 / templates.length;
  return templates.flatMap((t, i) =>
    t.zones.map((z) => ({
      id: newZoneId(prefix),
      x: round(i * slice + z.x * slice),
      y: round(z.y),
      w: round(z.w * slice),
      h: round(z.h),
    })),
  );
}

export const area = (r: Rect) => r.w * r.h;
export const aspect = (r: Rect) => (r.w * 16) / (r.h * 9); // on a 16:9 screen

/** Usage frequency per app in [0,1] from interaction logs (share of open/focus events and time). */
export function usageFrequency(logs: InteractionLog[]): Record<string, number> {
  const score: Record<string, number> = {};
  for (const l of logs) {
    if (l.action === "open" || l.action === "focus" || l.action === "accept") {
      score[l.appId] = (score[l.appId] ?? 0) + 1 + (l.durationSec ?? 0) / 600;
    }
  }
  const max = Math.max(1, ...Object.values(score));
  return Object.fromEntries(Object.entries(score).map(([k, v]) => [k, v / max]));
}

/**
 * [tool_3 evaluate] → cost_matrix_1.
 * cost(app, zone) in [0,1] (1 = infeasible) combines:
 *  - size fit: zone smaller than the app's minimum size or the constraint minimum → infeasible
 *  - shape fit: aspect ratio vs. the app's preferred shape
 *  - prominence: relevant / frequently used apps should get large, central zones
 */
export function computeCostMatrix(
  recs: AppRecommendation[],
  zones: Zone[],
  constraints: LayoutConstraints,
  logs: InteractionLog[],
): CostMatrix {
  const freq = usageFrequency(logs);
  const maxArea = Math.max(...zones.map(area), 1e-6);
  const costs = recs.map((rec) => {
    const app = APP_BY_ID[rec.appId];
    return zones.map((z) => {
      if (z.w < constraints.minZoneWidth || z.h < constraints.minZoneHeight) return 1;
      if (!app) return 1;
      const sizePenalty = Math.max(0, app.minW - z.w) / app.minW + Math.max(0, app.minH - z.h) / app.minH;
      const a = aspect(z);
      const shape =
        app.prefers === "wide" ? (a >= 1.3 ? 0 : 1 - a / 1.3)
        : app.prefers === "tall" ? (a <= 1 ? 0 : Math.min(1, (a - 1) / 1.5))
        : app.prefers === "small" ? area(z) / maxArea
        : 1 - area(z) / maxArea; // large
      const centrality = 1 - Math.min(1, Math.abs(z.x + z.w / 2 - 0.5) * 2);
      const prominence = (area(z) / maxArea) * 0.7 + centrality * 0.3;
      const importance = 0.7 * rec.relevance + 0.3 * (freq[rec.appId] ?? 0);
      const prominenceCost = importance * (1 - prominence) + (1 - importance) * prominence * 0.5;
      const c = 0.35 * Math.min(1, sizePenalty) + 0.25 * shape + 0.4 * prominenceCost;
      return round(Math.min(0.99, c), 2);
    });
  });
  return { appIds: recs.map((r) => r.appId), zoneIds: zones.map((z) => z.id), costs };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** [tool_3 compose] → assignment_prompt_1 (built only from the preceding state). */
export function composeAssignmentPrompt(
  goal: string,
  zones: Zone[],
  constraints: LayoutConstraints,
  recs: AppRecommendation[],
  matrix: CostMatrix,
): string {
  const zoneLines = zones
    .map((z) => `- ${z.id}: x=${pct(z.x)} y=${pct(z.y)} width=${pct(z.w)} height=${pct(z.h)} (area ${pct(area(z))})`)
    .join("\n");
  const appLines = recs
    .map((r) => `- ${r.appId} (${APP_BY_ID[r.appId]?.name ?? r.appId}): relevance ${r.relevance.toFixed(2)} — ${r.reason}`)
    .join("\n");
  const header = ["app \\ zone", ...matrix.zoneIds].join(" | ");
  const rows = matrix.appIds.map((a, i) => [a, ...matrix.costs[i].map((c) => c.toFixed(2))].join(" | ")).join("\n");
  return `The user's goal: "${goal}"

Screen zones (fractions of a 16:9 screen):
${zoneLines}

Recommended apps with relevance to the goal:
${appLines}

Placement cost matrix (lower is better, 1.00 = infeasible):
${header}
${rows}

Constraints:
- at most ${constraints.maxApps} apps; each zone holds at most one app and each app at most one zone
- pinned apps that must be placed: ${constraints.pinnedApps.join(", ") || "none"}
- never use a cell with cost 1.00

Assign apps to zones so that the most relevant apps get the most suitable zones and total cost is low. It is fine to leave low-relevance apps or zones unused. Give a one-sentence rationale per assignment.`;
}

/**
 * [tool_3 execute] → optimized_zones_1.
 * Validates the model's assignments (unknown ids, duplicates — keeps the more relevant app),
 * then optimizes geometry: empty zones are merged into an adjacent assigned zone that shares
 * a full edge, so no screen space is wasted, and a gap is applied between windows.
 */
export function executeAssignments(
  assignments: AppAssignment[],
  zones: Zone[],
  recs: AppRecommendation[],
  gap: number,
): { optimizedZones: Zone[]; dropped: string[] } {
  const rel = Object.fromEntries(recs.map((r) => [r.appId, r.relevance]));
  const dropped: string[] = [];
  const sorted = [...assignments].sort((a, b) => (rel[b.appId] ?? 0) - (rel[a.appId] ?? 0));
  const usedZones = new Set<string>();
  const usedApps = new Set<string>();
  const zoneById = Object.fromEntries(zones.map((z) => [z.id, z]));
  const work: Zone[] = zones.map((z) => ({ ...z }));
  for (const a of sorted) {
    if (!zoneById[a.zoneId] || !APP_BY_ID[a.appId] || usedZones.has(a.zoneId) || usedApps.has(a.appId)) {
      dropped.push(`${a.appId}→${a.zoneId}`);
      continue;
    }
    usedZones.add(a.zoneId);
    usedApps.add(a.appId);
    work.find((z) => z.id === a.zoneId)!.appId = a.appId;
  }
  // Merge empty zones into neighbors sharing a full edge (repeat until stable).
  const eps = 1e-3;
  const near = (a: number, b: number) => Math.abs(a - b) < eps;
  let changed = true;
  while (changed) {
    changed = false;
    for (const empty of work.filter((z) => !z.appId)) {
      const n = work.find(
        (z) =>
          z.appId &&
          ((near(z.y, empty.y) && near(z.h, empty.h) && (near(z.x + z.w, empty.x) || near(empty.x + empty.w, z.x))) ||
            (near(z.x, empty.x) && near(z.w, empty.w) && (near(z.y + z.h, empty.y) || near(empty.y + empty.h, z.y)))),
      );
      if (n) {
        const x = Math.min(n.x, empty.x), y = Math.min(n.y, empty.y);
        n.w = Math.max(n.x + n.w, empty.x + empty.w) - x;
        n.h = Math.max(n.y + n.h, empty.y + empty.h) - y;
        n.x = x; n.y = y;
        work.splice(work.indexOf(empty), 1);
        changed = true;
        break;
      }
    }
  }
  const optimizedZones = work
    .filter((z) => z.appId)
    .map((z) => ({ ...z, x: z.x + gap / 2, y: z.y + gap / 2, w: z.w - gap, h: z.h - gap }));
  return { optimizedZones, dropped };
}
