// Deterministic tool steps that run on both server and client.
import type { PerceptionEntry } from "./types.ts";

/** Process 4: predictions + confidence_threshold -> [tool select] -> visible_predictions */
export function filterPredictions(p: PerceptionEntry | null, threshold: number): PerceptionEntry | null {
  if (!p) return null;
  return {
    ...p,
    objects: p.objects.filter((o) => o.confidence >= threshold),
    actions: p.actions.filter((a) => a.confidence >= threshold),
    taskState: p.taskState && p.taskState.confidence >= threshold ? p.taskState : null,
  };
}

/** Numbered steps parsed from task_description (used for validation of task_state). */
export function parseSteps(task: string): string[] {
  return task
    .split("\n")
    .map((l) => l.match(/^\s*(\d+)[.)]\s*(.+)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => m[2].trim());
}


/** Stable colour per label for overlays, timeline and 3D view. */
export function labelColor(label: string): string {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 70%, 58%)`;
}
