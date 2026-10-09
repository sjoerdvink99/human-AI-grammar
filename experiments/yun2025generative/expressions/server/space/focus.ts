// Process 4: focused whiteboard.
// space_pages -> [human select] selected_pages -> [human specify] focus_areas -> [tool_1 match] focused_chunks
// -> [model_1 compose]~ sticky_notes_2 + topic_summary_2 -> [tool_2 translate] insights_whiteboard_2
import type { Whiteboard } from '../../shared/types.ts';
import { newId } from '../lib/db.ts';
import { composeBoard, layoutBoard, saveBoard } from './board.ts';
import { matchByTerms } from './insights.ts';
import { ensureSpaceIndex } from './store.ts';

export async function generateFocusedBoard(
  input: { selectedPageIds: string[]; focusAreas: string[] },
  log: (m: string) => void,
): Promise<Whiteboard> {
  const focusAreas = [...new Set(input.focusAreas.map((f) => f.trim()).filter(Boolean))];
  if (!input.selectedPageIds.length) throw new Error('Select at least one page');
  if (!focusAreas.length) throw new Error('Specify at least one focus area');

  const all = await ensureSpaceIndex(log);
  const idx = all.chunks.map((c, i) => i).filter((i) => input.selectedPageIds.includes(all.chunks[i].pageId));
  const chunks = idx.map((i) => all.chunks[i]);
  const vectors = idx.map((i) => all.vectors[i]);
  if (!chunks.length) throw new Error('Selected pages have no content');

  log('Matching passages from the selected pages to each focus area (tool_1 match)…');
  const groups = focusAreas.map((topic) => ({ topic, chunks: matchByTerms(topic, chunks, vectors, 5) }));

  log('Composing sticky notes and summary (model_1 compose)…');
  const { stickyNotes, topicSummary } = await composeBoard(
    groups,
    `Build a focused board. The user selected specific pages and asked to focus on these areas: ${focusAreas.join('; ')}. Only write notes relevant to each focus area; if a focus area has no supporting passages, write a single note saying the selected pages do not cover it.`,
  );

  log('Laying out whiteboard (tool_2 translate)…');
  const board: Whiteboard = {
    id: newId(),
    kind: 'focused',
    title: `Focused: ${focusAreas.join(', ')}`,
    createdAt: new Date().toISOString(),
    topics: focusAreas,
    selectedPageIds: input.selectedPageIds,
    followUps: [],
    ...layoutBoard(stickyNotes, topicSummary, focusAreas),
  };
  saveBoard(board);
  return board;
}
