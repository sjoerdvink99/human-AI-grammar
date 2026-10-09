// P12 tool extract: provenance_links (graph) for a focused item.
import type { Sketch } from './types.ts';

export interface ProvNode { id: string; kind: 'sketch' | 'input'; label: string; svgId?: string | null; depth: number; onBoard: boolean; focus?: boolean }
export interface ProvLink { from: string; to: string }
export interface ProvenanceLinks { nodes: ProvNode[]; links: ProvLink[] }

export function extractProvenance(focusId: string, archive: Record<string, Sketch>, board: Sketch[], maxDepth = 4): ProvenanceLinks {
  const all: Record<string, Sketch> = { ...archive };
  for (const s of board) all[s.id] = s;
  const onBoard = new Set(board.map((s) => s.id));
  const nodes = new Map<string, ProvNode>();
  const links: ProvLink[] = [];

  const visit = (id: string, depth: number) => {
    const s = all[id];
    if (!s) return;
    if (nodes.has(id)) return;
    nodes.set(id, { id, kind: 'sketch', label: s.provenance.process, svgId: s.svgId, depth, onBoard: onBoard.has(id), focus: depth === 0 });
    // Human/tool inputs of this step become one input node.
    const inputId = `${id}:in`;
    nodes.set(inputId, { id: inputId, kind: 'input', label: s.provenance.inputs.join(' · ') || s.provenance.process, depth: depth + 1, onBoard: true });
    links.push({ from: inputId, to: id });
    if (depth >= maxDepth) return;
    for (const p of s.provenance.parents) {
      links.push({ from: p, to: id });
      visit(p, depth + 1);
    }
  };
  visit(focusId, 0);

  // Direct descendants (depth -1) so the user sees what was derived from the focus.
  for (const s of Object.values(all)) {
    if (s.provenance.parents.includes(focusId) && !nodes.has(s.id)) {
      nodes.set(s.id, { id: s.id, kind: 'sketch', label: s.provenance.process, svgId: s.svgId, depth: -1, onBoard: onBoard.has(s.id) });
      links.push({ from: focusId, to: s.id });
    }
  }
  return { nodes: [...nodes.values()], links };
}
