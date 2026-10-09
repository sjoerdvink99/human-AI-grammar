// draft: artifact language — ordered blocks, each linked to the outline node it was written from.
import { flatten, type Outline, type OutlineNode } from "./outline.ts";

export type BlockKind = "intro" | "heading" | "paragraph";

export interface DraftBlock {
  id: string;
  nodeId: string;
  kind: BlockKind;
  text: string;
  /** node text at the time the block was written; differs from node.text when the outline changed */
  sourceText: string;
}

export interface Draft {
  blocks: DraftBlock[];
}

/** a span the writer selected in the draft (all *_focus_1 selections) */
export interface SpanSelection {
  blockId: string;
  start: number;
  end: number;
  text: string;
}

export interface GeneratedBlock {
  nodeId: string;
  text: string;
}

export function blockKindFor(n: OutlineNode): BlockKind {
  if (n.kind === "thesis") return "intro";
  if (n.kind === "aspect") return "heading";
  return "paragraph";
}

/** nodes whose block is produced by a model (headings are deterministic) */
export function needsModel(n: OutlineNode): boolean {
  return blockKindFor(n) !== "heading";
}

/**
 * [tool compose] (P4, P5, P7, P9): outline + generated blocks (+ previous draft) -> draft.
 * Blocks follow the outline's pre-order. A node keeps its existing block unless a new one was generated.
 * Heading blocks are taken from the node text directly.
 */
export function composeDraft(outline: Outline, prev: Draft | null, generated: GeneratedBlock[]): Draft {
  const gen = new Map(generated.map((g) => [g.nodeId, g.text]));
  const old = new Map((prev?.blocks ?? []).map((b) => [b.nodeId, b]));
  const blocks: DraftBlock[] = [];
  for (const { node: n } of flatten(outline)) {
    const kind = blockKindFor(n);
    const existing = old.get(n.id);
    if (gen.has(n.id)) {
      blocks.push({ id: existing?.id ?? `b_${n.id}`, nodeId: n.id, kind, text: gen.get(n.id)!.trim(), sourceText: n.text });
    } else if (kind === "heading") {
      const keep = existing && existing.sourceText === n.text;
      blocks.push(keep ? existing : { id: existing?.id ?? `b_${n.id}`, nodeId: n.id, kind, text: n.text, sourceText: n.text });
    } else if (existing) {
      blocks.push(existing);
    }
  }
  return { blocks };
}

/** P5: nodes whose draft block is missing or out of date with the outline */
export function staleNodes(outline: Outline, draft: Draft | null): OutlineNode[] {
  const byNode = new Map((draft?.blocks ?? []).map((b) => [b.nodeId, b]));
  return flatten(outline)
    .map((f) => f.node)
    .filter((n) => {
      const b = byNode.get(n.id);
      return !b || b.sourceText !== n.text;
    });
}

/** blocks that no longer correspond to an outline node (shown so they are not lost silently) */
export function orphanBlocks(outline: Outline, draft: Draft): DraftBlock[] {
  const ids = new Set(flatten(outline).map((f) => f.node.id));
  return draft.blocks.filter((b) => !ids.has(b.nodeId));
}

export function draftToText(d: Draft): string {
  return d.blocks.map((b) => (b.kind === "heading" ? `## ${b.text}` : b.text)).join("\n\n");
}

export function findBlock(d: Draft, blockId: string): DraftBlock | null {
  return d.blocks.find((b) => b.id === blockId) ?? null;
}

/** P13 [tool extract]: refinement_focus_1 -> refinement_block_1 */
export function extractBlock(d: Draft, span: SpanSelection): DraftBlock | null {
  return findBlock(d, span.blockId);
}

export function replaceBlock(d: Draft, blockId: string, text: string): Draft {
  return { blocks: d.blocks.map((b) => (b.id === blockId ? { ...b, text } : b)) };
}

export function replaceBlockForNode(d: Draft, nodeId: string, text: string, sourceText: string): Draft {
  return { blocks: d.blocks.map((b) => (b.nodeId === nodeId ? { ...b, text, sourceText } : b)) };
}

/**
 * [tool modify] (P8, P12): replace the selected span with the chosen text.
 * Uses the recorded offsets when the block is unchanged, otherwise searches for the selected text.
 * Returns null when the span can no longer be found.
 */
export function replaceSpan(d: Draft, span: SpanSelection, replacement: string): Draft | null {
  const b = findBlock(d, span.blockId);
  if (!b) return null;
  let start = span.start;
  if (b.text.slice(span.start, span.end) !== span.text) {
    start = b.text.indexOf(span.text);
    if (start < 0) return null;
  }
  const text = b.text.slice(0, start) + replacement.trim() + b.text.slice(start + span.text.length);
  return replaceBlock(d, b.id, text);
}

/** P15 [tool match]: text_focus_1 -> corresponding_node_1 */
export function matchSpanToNode(d: Draft, span: SpanSelection): string | null {
  return findBlock(d, span.blockId)?.nodeId ?? null;
}

/** P16 [tool match]: outline_focus_1 -> corresponding_text_1 */
export function matchNodeToBlock(d: Draft, nodeId: string): string | null {
  return d.blocks.find((b) => b.nodeId === nodeId)?.id ?? null;
}
