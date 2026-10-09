// Process 5 [tool_1 extract]: history + selected_path -> selected_history + screenshots
import type { HistoryEntry } from '../types';

export interface Screenshot { figure: string; title: string; entry: string; svg: string }

export function extractPath(history: HistoryEntry[], path: string[]): { selected_history: Omit<HistoryEntry, 'snapshots'>[]; screenshots: Screenshot[] } {
  const entries = path.map((id) => history.find((h) => h.id === id)).filter((h): h is HistoryEntry => !!h)
    .sort((a, b) => a.time - b.time);
  const screenshots: Screenshot[] = [];
  for (const h of entries) {
    // one screenshot per selected entry: the snapshot of the view the entry concerns, else the first view
    const viewId = (h.details as { viewId?: string } | null)?.viewId;
    const snap = h.snapshots.find((s) => s.viewId === viewId) ?? h.snapshots[0];
    if (snap) screenshots.push({ figure: `fig${screenshots.length + 1}`, title: `${snap.title} — ${h.summary}`.slice(0, 160), entry: h.id, svg: snap.svg });
  }
  return {
    selected_history: entries.map(({ snapshots: _s, ...rest }) => rest),
    screenshots,
  };
}

/** history -> interaction_stream layout ([tool_1 translate]): one node per entry, lanes by kind, x by order. */
export const LANES: HistoryEntry['kind'][] = ['data', 'task', 'selection', 'insights', 'question-insights', 'qa'];
export function streamLayout(history: HistoryEntry[], width: number, laneH = 44, pad = 120) {
  const step = history.length > 1 ? (width - pad - 30) / (history.length - 1) : 0;
  return history.map((h, i) => ({
    entry: h,
    x: pad + i * step,
    y: 24 + LANES.indexOf(h.kind) * laneH,
  }));
}

export function svgToDataUrl(svg: string): string {
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}
