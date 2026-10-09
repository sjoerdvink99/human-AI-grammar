// Deterministic [tool ...] steps from the design. Pure functions, unit-tested in tools.test.ts.
import type { Edge, XYPosition } from '@xyflow/react';
import type { Canvas, CanvasNode, Clipboard, Exchange, LevelMode, SemanticLevel } from './types';

let counter = 0;
export const newId = (prefix = 'n') => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const NODE_W = 320;
const DEFAULT_H = 110;

/** Split a response into the units that get one line summary each. */
export function splitParagraphs(text: string): string[] {
  let parts = text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) parts = text.split(/\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1 && text.length > 400) {
    const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
    parts = [];
    for (let i = 0; i < sentences.length; i += 2) parts.push(sentences.slice(i, i + 2).join(' '));
  }
  if (parts.length > 12) parts = [...parts.slice(0, 11), parts.slice(11).join(' ')];
  return parts.length ? parts : [text.trim()];
}

/** Process 8 [tool select]: zoom_level -> semantic_level. */
export function levelForZoom(zoom: number): SemanticLevel {
  if (zoom >= 0.75) return 'full';
  if (zoom >= 0.5) return 'lines';
  if (zoom >= 0.3) return 'summary';
  return 'keywords';
}

export function effectiveLevel(mode: LevelMode, zoom: number): SemanticLevel {
  return mode === 'auto' ? levelForZoom(zoom) : mode;
}

/** Process 8/9 [tool extract]: pick displayed_text for a response at a semantic level. Falls back to full text while abstractions are missing. */
export function displayedText(ex: Exchange, level: SemanticLevel): { level: SemanticLevel; lines: string[] } {
  const a = ex.abstractions;
  const full = { level: 'full' as const, lines: splitParagraphs(ex.answer ?? '') };
  if (level === 'full' || !a || a.status !== 'ready') return full;
  if (level === 'lines' && a.lineSummaries?.length) return { level, lines: a.lineSummaries };
  if (level === 'summary' && a.summary) return { level, lines: [a.summary] };
  if (level === 'keywords' && a.keywords?.length) return { level, lines: a.keywords };
  return full;
}

/** Process 2 [tool extract]: the prompt a node contributes. */
export function nodeTopic(node: CanvasNode): string {
  return (node.data.text || node.data.thread[0]?.prompt || '').trim();
}

/** Process 14 [tool extract]: canvas_texts_1*. */
export function canvasTexts(canvas: Canvas): string[] {
  const out: string[] = [];
  for (const n of canvas.nodes) {
    if (n.data.text.trim()) out.push(n.data.text.trim());
    for (const ex of n.data.thread) if (ex.answer) out.push(ex.answer);
  }
  return out;
}

type Box = { x: number; y: number; w: number; h: number };
const boxOf = (n: CanvasNode): Box => ({
  x: n.position.x,
  y: n.position.y,
  w: n.measured?.width ?? n.width ?? NODE_W,
  h: n.measured?.height ?? n.height ?? DEFAULT_H,
});
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + 20 && b.x < a.x + a.w + 20 && a.y < b.y + b.h + 20 && b.y < a.y + a.h + 20;

/** Positions for `count` new nodes placed to the right of `parent`, avoiding existing nodes. */
export function placeChildren(parent: CanvasNode, existing: CanvasNode[], count: number, itemH = DEFAULT_H): XYPosition[] {
  const p = boxOf(parent);
  const gap = 30;
  const total = count * itemH + (count - 1) * gap;
  const x = p.x + p.w + 120;
  let y0 = p.y + p.h / 2 - total / 2;
  const others = existing.filter((n) => n.id !== parent.id).map(boxOf);
  const column = (y: number): Box => ({ x, y, w: NODE_W, h: total });
  for (let i = 0; i < 50 && others.some((o) => overlaps(o, column(y0))); i++) y0 += 60;
  return Array.from({ length: count }, (_, i) => ({ x, y: y0 + i * (itemH + gap) }));
}

/** Process 21 [tool extract]: transfer_selection_1 -> copied_subgraph_1. */
export function copySubgraph(nodes: CanvasNode[], edges: Edge[], selectedIds: Set<string>): Clipboard | null {
  const sel = nodes.filter((n) => selectedIds.has(n.id));
  if (!sel.length) return null;
  const minX = Math.min(...sel.map((n) => n.position.x));
  const minY = Math.min(...sel.map((n) => n.position.y));
  return {
    nodes: sel.map((n) => ({
      id: n.id,
      type: 'text',
      position: { x: n.position.x - minX, y: n.position.y - minY },
      data: structuredClone(n.data),
    })),
    edges: edges.filter((e) => selectedIds.has(e.source) && selectedIds.has(e.target)).map((e) => ({ ...e })),
  };
}

/** Process 21 [tool compose]: copied_subgraph_1 + paste_location_1 -> nodes/edges to add, with fresh ids. */
export function pasteSubgraph(clip: Clipboard, at: XYPosition): Clipboard {
  const ids = new Map(clip.nodes.map((n) => [n.id, newId('n')]));
  return {
    nodes: clip.nodes.map((n) => ({
      ...n,
      id: ids.get(n.id)!,
      selected: true,
      position: { x: at.x + n.position.x, y: at.y + n.position.y },
      data: {
        ...structuredClone(n.data),
        busy: null,
        sourceNodeId: n.data.sourceNodeId && ids.has(n.data.sourceNodeId) ? ids.get(n.data.sourceNodeId) : undefined,
      },
    })),
    edges: clip.edges.map((e) => ({ ...e, id: newId('e'), source: ids.get(e.source)!, target: ids.get(e.target)! })),
  };
}

/** All canvases in the branch rooted at `id` (process 22). */
export function branchIds(canvases: Record<string, Canvas>, id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++)
    for (const c of Object.values(canvases)) if (c.parentId === out[i]) out.push(c.id);
  return out;
}

export function rootOf(canvases: Record<string, Canvas>, id: string): string {
  let cur = canvases[id];
  const seen = new Set<string>();
  while (cur?.parentId && canvases[cur.parentId] && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = canvases[cur.parentId];
  }
  return cur?.id ?? id;
}

export function ancestors(canvases: Record<string, Canvas>, id: string): Canvas[] {
  const out: Canvas[] = [];
  let cur = canvases[id];
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? canvases[cur.parentId] : (undefined as unknown as Canvas);
    if (out.length > 50) break;
  }
  return out;
}

export const childrenOf = (canvases: Record<string, Canvas>, id: string | null) =>
  Object.values(canvases).filter((c) => c.parentId === id).sort((a, b) => a.createdAt - b.createdAt);
