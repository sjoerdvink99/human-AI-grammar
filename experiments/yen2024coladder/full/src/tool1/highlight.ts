// tool_1 translate (process 5): correspondences* → highlight_view.
import type { Correspondence } from '../apiTypes.ts';
import type { PromptTree } from '../types.ts';

export interface Mark { start: number; end: number; score: number; selected?: boolean }
export interface HighlightView {
  phrase: string;
  /** Character ranges to highlight in each block's text. */
  blockMarks: Record<string, Mark[]>;
  /** 1-based program lines to highlight with their relevance. */
  codeLines: { line: number; score: number }[];
  dropped: number;
}

function findCi(hay: string, needle: string): number {
  return hay.toLowerCase().indexOf(needle.toLowerCase());
}

/** Locate a code fragment in the program, tolerating indentation differences. */
export function locateCode(programLines: string[], fragment: string): [number, number] | null {
  const frag = fragment.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!frag.length) return null;
  for (let i = 0; i < programLines.length; i++) {
    if (programLines[i].trim() !== frag[0]) continue;
    let j = i, k = 0;
    while (j < programLines.length && k < frag.length) {
      const pl = programLines[j].trim();
      if (!pl) { j++; continue; }
      if (pl !== frag[k]) break;
      j++; k++;
    }
    if (k === frag.length) return [i + 1, j];
  }
  // fall back to a single-line containment match
  const idx = programLines.findIndex((l) => l.includes(frag[0]));
  return idx >= 0 ? [idx + 1, idx + 1] : null;
}

export function buildHighlightView(
  correspondences: Correspondence[],
  tree: PromptTree,
  indexToId: Record<number, string>,
  program: string,
  selected: { blockId: string; text: string; start: number },
): HighlightView {
  const blockMarks: Record<string, Mark[]> = {
    [selected.blockId]: [{ start: selected.start, end: selected.start + selected.text.length, score: 1, selected: true }],
  };
  const lineScore = new Map<number, number>();
  const programLines = program.split('\n');
  let dropped = 0;

  for (const c of correspondences) {
    let ok = false;
    const id = indexToId[c.block];
    const block = id ? tree.blocks[id] : undefined;
    if (block && c.phrase) {
      const at = findCi(block.text, c.phrase);
      if (at >= 0) {
        ok = true;
        const marks = (blockMarks[id] ??= []);
        if (!marks.some((m) => m.start < at + c.phrase.length && at < m.end)) marks.push({ start: at, end: at + c.phrase.length, score: c.score });
      }
    }
    if (c.code) {
      const range = locateCode(programLines, c.code);
      if (range) {
        ok = true;
        for (let l = range[0]; l <= range[1]; l++) lineScore.set(l, Math.max(lineScore.get(l) ?? 0, c.score));
      }
    }
    if (!ok) dropped++;
  }
  for (const marks of Object.values(blockMarks)) marks.sort((a, b) => a.start - b.start);
  return {
    phrase: selected.text,
    blockMarks,
    codeLines: [...lineScore].map(([line, score]) => ({ line, score })).sort((a, b) => a.line - b.line),
    dropped,
  };
}
