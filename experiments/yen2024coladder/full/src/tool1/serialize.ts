// tool_1 translate — prompt serialization: prompt_tree → generation_prompt.
import type { PromptTree } from '../types.ts';
import { flatten } from './tree.ts';

export interface Serialized {
  /** generation_prompt — the prompt tree serialized with block indices and depths. */
  text: string;
  indexToId: Record<number, string>;
  idToIndex: Record<string, number>;
  count: number;
}

const FLAG_TEXT = { new: '{new}', edited: '{edited}', moved: '{moved}' } as const;

export function serializeTree(tree: PromptTree, withFlags = false): Serialized {
  const indexToId: Record<number, string> = {};
  const idToIndex: Record<string, number> = {};
  const lines = flatten(tree).map(({ block, depth, index }) => {
    indexToId[index] = block.id;
    idToIndex[block.id] = index;
    const flags = withFlags
      ? [block.flag ? FLAG_TEXT[block.flag] : '', block.codeEdited ? '{code edited by programmer}' : ''].filter(Boolean).join(' ')
      : '';
    const text = block.text.trim().replace(/\s*\n\s*/g, ' ') || '(empty)';
    return `[${index}] (depth ${depth})${flags ? ' ' + flags : ''} ${text}`;
  });
  return { text: lines.join('\n'), indexToId, idToIndex, count: lines.length };
}
