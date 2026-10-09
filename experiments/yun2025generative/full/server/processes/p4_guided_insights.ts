// Process 4 — Guided User Insights
// (space_pages_1)* -> [human select] -> + (selected_pages_1)*
//   -> [human specify] -> + (focus_areas_1)*
//   -> [tool_1 match] -> (focus_areas_1)* + (focused_chunks_1)*
//   -> [model_1 compose]~ -> (sticky_notes_2)* + (topic_summary_2)
//   -> [tool_2 translate] -> (insights_whiteboard_2)
// The two human steps happen in the UI (GuidedInsightsForm); this runs the rest.
import { embed } from '../embed.ts';
import { topK } from '../vectorSearch.ts';
import { save } from '../store.ts';
import { toLink } from './p2_qa.ts';
import { applyWhiteboard, composeInsights, ensurePageVectors, newInsightsWidget } from './p3_insights.ts';
import type { Chunk, InsightsWidget, Space } from '../types.ts';

const FOCUS_K = 6;

export function startGuidedInsights(space: Space, selectedPageIds: string[], focusAreas: string[]): InsightsWidget {
  const pageIds = selectedPageIds.filter((id) => space.pages.some((p) => p.id === id));
  const areas = [...new Set(focusAreas.map((a) => a.trim()).filter(Boolean))];
  if (!pageIds.length) throw Object.assign(new Error('Select at least one document.'), { status: 400 });
  if (!areas.length) throw Object.assign(new Error('Specify at least one focus area.'), { status: 400 });
  if (areas.length > 6) throw Object.assign(new Error('At most 6 focus areas.'), { status: 400 });
  const w = newInsightsWidget('guided', `Guided: ${areas.join(', ')}`.slice(0, 80), pageIds, areas);
  space.widgets.push(w);
  save();
  void runGuidedInsights(space, w);
  return w;
}

async function runGuidedInsights(space: Space, w: InsightsWidget) {
  try {
    const chunks = space.pages.filter((p) => w.selectedPageIds.includes(p.id)).flatMap((p) => p.chunks);
    w.progress = 'Retrieving passages for focus areas';
    save();
    await ensurePageVectors(chunks);
    // tool_1 match: focus_areas → focused_chunks, restricted to selected_pages
    const areaVecs = await embed(w.focusAreas);
    const focused: Record<string, Chunk[]> = {};
    w.focusAreas.forEach((a, i) => (focused[a] = topK(chunks, areaVecs[i], FOCUS_K).map((r) => r.item)));
    w.topics = w.focusAreas;
    w.supporting = Object.fromEntries(Object.entries(focused).map(([a, cs]) => [a, cs.map((c) => toLink(space, c))]));
    w.progress = 'Writing sticky notes';
    save();
    // model_1 compose
    const out = await composeInsights(space, focused, 'focus area');
    // tool_2 translate
    applyWhiteboard(w, out.notes, out.summary, w.focusAreas);
    w.status = 'done';
    w.progress = undefined;
  } catch (e) {
    w.status = 'error';
    w.error = (e as Error).message;
  }
  save();
}
