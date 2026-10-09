// Process 18/19 — [tool_1 translate]: board records (r52) → moodboard visual (r53) layout.
export interface BoardItem {
  id: string;
  prompt: string; // the instruction (r10, r13, …, r48) or passage (r50) that produced the image
  svg?: string; // the image (r11, r14, …, r51)
  status: 'pending' | 'done' | 'error';
  error?: string;
  source: string; // which process produced it
  mode: 'prompt' | 'passage';
  createdAt: number;
}

/** One version of r52: which items are on the board and which are pinned. */
export interface BoardVersion {
  removed: string[];
  pinned: string[];
}

export interface Tile { id: string; x: number; y: number; size: number }
export interface Header { label: string; y: number }
export interface BoardLayout { width: number; height: number; tiles: Tile[]; headers: Header[] }

export const TILE = 150;
const GAP = 10;
const HEADER = 28;

export function visibleItems(items: BoardItem[], v: BoardVersion): BoardItem[] {
  const removed = new Set(v.removed);
  return items.filter((i) => !removed.has(i.id));
}

/** Groups: pinned first, then one group per source process (newest group first); items in a grid. */
export function layoutBoard(items: BoardItem[], v: BoardVersion, width: number): BoardLayout {
  const pinned = new Set(v.pinned);
  const vis = visibleItems(items, v);
  const groups: [string, BoardItem[]][] = [];
  const pinnedItems = vis.filter((i) => pinned.has(i.id));
  if (pinnedItems.length) groups.push(['★ Pinned', pinnedItems]);
  const bySource = new Map<string, BoardItem[]>();
  for (const it of [...vis].filter((i) => !pinned.has(i.id)).sort((a, b) => b.createdAt - a.createdAt)) {
    if (!bySource.has(it.source)) bySource.set(it.source, []);
    bySource.get(it.source)!.push(it);
  }
  groups.push(...bySource);

  const cols = Math.max(1, Math.floor((width - GAP) / (TILE + GAP)));
  const tiles: Tile[] = [];
  const headers: Header[] = [];
  let y = GAP;
  for (const [label, list] of groups) {
    headers.push({ label: `${label} (${list.length})`, y });
    y += HEADER;
    list.forEach((it, i) => {
      tiles.push({ id: it.id, x: GAP + (i % cols) * (TILE + GAP), y: y + Math.floor(i / cols) * (TILE + GAP), size: TILE });
    });
    y += Math.ceil(list.length / cols) * (TILE + GAP) + GAP;
  }
  return { width, height: Math.max(y, 200), tiles, headers };
}
