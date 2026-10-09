// Process 3: (sessions* + session_filters) -> [tool select] -> matching_sessions*
import type { SessionFilters, SessionSummary } from "../shared/types.ts";

export function filterSessions(sessions: SessionSummary[], f: SessionFilters): SessionSummary[] {
  const text = f.text?.trim().toLowerCase();
  return sessions.filter((s) => {
    if (text && !`${s.name}\n${s.taskDescription}`.toLowerCase().includes(text)) return false;
    if (f.from && s.startedAt < new Date(f.from).toISOString()) return false;
    if (f.to) {
      const end = new Date(f.to);
      end.setUTCHours(23, 59, 59, 999);
      if (s.startedAt > end.toISOString()) return false;
    }
    if (f.minDuration != null && s.duration < f.minDuration) return false;
    if (f.maxDuration != null && s.duration > f.maxDuration) return false;
    if (f.objects?.length && !f.objects.every((o) => s.objectLabels.includes(o))) return false;
    if (f.actions?.length && !f.actions.every((a) => s.actionLabels.includes(a))) return false;
    if (f.hasErrors === true && s.errorCount === 0) return false;
    if (f.hasErrors === false && s.errorCount > 0) return false;
    return true;
  });
}
