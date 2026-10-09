// tool_1 compose (process 2): insert step_mappings as child prompt blocks and split the
// block's code segment among them. The program text (code_1) is unchanged.
import type { StepMapping } from '../apiTypes.ts';
import type { Code, PromptTree } from '../types.ts';
import { insertChild } from './tree.ts';

export function composeSteps(tree: PromptTree, code: Code, blockId: string, steps: StepMapping[]): { tree: PromptTree; code: Code; childIds: string[] } {
  const lines = (code.segments[blockId] ?? '').split('\n');
  const sorted = [...steps].sort((a, b) => a.startLine - b.startLine);
  // Assign every line to a step: gaps are attached to the following step (or the last one),
  // so that the concatenated children reproduce the original segment exactly.
  const bounds = sorted.map((s, i) => ({
    summary: s.summary,
    from: i === 0 ? 1 : sorted[i - 1].endLine + 1,
    to: i === sorted.length - 1 ? lines.length : s.endLine,
  }));

  let t = tree;
  const segments = { ...code.segments };
  const childIds: string[] = [];
  bounds.forEach((b, i) => {
    // New children go before any existing children, since the parent's own code precedes them.
    const [nt, id] = insertChild(t, blockId, b.summary, i, undefined);
    t = nt;
    childIds.push(id);
    segments[id] = lines.slice(b.from - 1, b.to).join('\n').replace(/^\n+|\s+$/g, '');
  });
  segments[blockId] = '';
  return { tree: t, code: { segments }, childIds };
}
