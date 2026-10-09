// Deterministic (tool) operations on draft: artifact language.
import type { Draft, Outline } from "./types";
import { orderedIds, sourceKey } from "./outline";

export function emptyDraft(): Draft {
  return { blocks: {} };
}

/** [tool compose] merge generated blocks into the draft (draft_blocks* -> draft). */
export function mergeBlocks(d: Draft, o: Outline, blocks: { nodeId: string; text: string; sourceKey?: string }[]): Draft {
  const out: Draft = { blocks: { ...d.blocks } };
  for (const b of blocks) {
    const n = o.nodes[b.nodeId];
    if (!n) continue;
    // sourceKey from request time: if the node changed while generating, the block stays stale.
    out.blocks[b.nodeId] = { text: b.text, sourceKey: b.sourceKey ?? sourceKey(n) };
  }
  return out;
}

/** [tool modify] replace one block's text (alternatives, fallacy revisions, refinement, direct edit). Keeps its source key. */
export function replaceBlock(d: Draft, nodeId: string, text: string): Draft {
  const prev = d.blocks[nodeId];
  if (!prev) return d;
  return { blocks: { ...d.blocks, [nodeId]: { ...prev, text } } };
}

/** Node ids whose block is missing or was generated from an older version of the node. */
export function staleIds(d: Draft, o: Outline): string[] {
  return orderedIds(o).filter((id) => {
    const b = d.blocks[id];
    return !b || b.sourceKey !== sourceKey(o.nodes[id]);
  });
}

/** Assembled draft in outline order (what the text editor shows). Blocks of removed nodes are dropped. */
export function assemble(d: Draft, o: Outline): { nodeId: string; text: string }[] {
  return orderedIds(o)
    .filter((id) => d.blocks[id])
    .map((id) => ({ nodeId: id, text: d.blocks[id].text }));
}

export function draftToPlainText(d: Draft, o: Outline): string {
  return assemble(d, o)
    .map((b) => b.text)
    .join("\n\n");
}

/** [tool match] process 15: text_focus (a block) -> corresponding_node. */
export function matchNode(o: Outline, blockNodeId: string | null): string | null {
  return blockNodeId && o.nodes[blockNodeId] ? blockNodeId : null;
}

/** [tool match] process 16: outline_focus (a node) -> corresponding_text (its block, if it has one). */
export function matchBlock(d: Draft, nodeId: string | null): string | null {
  return nodeId && d.blocks[nodeId] ? nodeId : null;
}
