// tool_1 — response parsing and block synchronization between code segments and the program text.
import type { Code, PromptTree } from '../types.ts';
import { flatten, insertAfter } from './tree.ts';

const MARKER = /^#\s*@block\s+(\d+|new)\b:?\s?(.*)$/;

export function markerLabel(text: string): string {
  const first = text.trim().split('\n')[0] ?? '';
  return first.length > 70 ? first.slice(0, 67) + '…' : first;
}

export interface Program {
  text: string;
  /** For each 0-based line, the block id it belongs to. */
  lineBlocks: string[];
  /** 1-based inclusive line range for each block's segment, including its marker line. */
  ranges: Record<string, { from: number; to: number }>;
}

/** Compose the full program from per-block segments, in pre-order, with marker lines. */
export function programText(tree: PromptTree, code: Code): Program {
  const lines: string[] = [];
  const lineBlocks: string[] = [];
  const ranges: Program['ranges'] = {};
  for (const { block, index } of flatten(tree)) {
    if (lines.length) { lines.push(''); lineBlocks.push(lineBlocks[lineBlocks.length - 1]); }
    const from = lines.length + 1;
    lines.push(`# @block ${index}: ${markerLabel(block.text)}`);
    lineBlocks.push(block.id);
    const seg = code.segments[block.id];
    if (seg) for (const l of seg.split('\n')) { lines.push(l); lineBlocks.push(block.id); }
    ranges[block.id] = { from, to: lines.length };
  }
  return { text: lines.join('\n'), lineBlocks, ranges };
}

export function hasCode(code: Code): boolean {
  return Object.values(code.segments).some((s) => s.trim());
}

/** Apply model segments (by block index) onto the code state. */
export function applySegments(code: Code, segments: { block: number; code: string }[], indexToId: Record<number, string>): Code {
  const next = { ...code.segments };
  for (const s of segments) {
    const id = indexToId[s.block];
    if (id) next[id] = s.code.replace(/\s+$/, '');
  }
  return { segments: next };
}

export interface SyncResult { tree: PromptTree; code: Code; changed: string[]; created: string[] }

/**
 * tool_1 modify (process 6): parse an edited program back into segments and propagate
 * the change to the prompt blocks — blocks whose code changed are flagged as edited in code,
 * and "# @block new: <prompt>" markers create new prompt blocks.
 */
export function syncFromProgram(text: string, tree: PromptTree, code: Code): SyncResult {
  const flat = flatten(tree);
  const indexToId: Record<string, string> = {};
  for (const f of flat) indexToId[String(f.index)] = f.block.id;

  let t = tree;
  const created: string[] = [];
  const parts: { id: string; lines: string[] }[] = [];
  const preamble: string[] = [];
  let lastId: string | null = null;

  for (const line of text.split('\n')) {
    const m = line.match(MARKER);
    if (m) {
      let id: string | undefined = m[1] === 'new' ? undefined : indexToId[m[1]];
      if (m[1] === 'new') {
        const [nt, nid] = insertAfter(t, lastId ?? flat[flat.length - 1]?.block.id ?? null, m[2].trim(), 'new');
        t = nt; id = nid; created.push(nid);
      }
      if (id) { parts.push({ id, lines: [] }); lastId = id; continue; }
    }
    if (parts.length) parts[parts.length - 1].lines.push(line);
    else preamble.push(line);
  }

  const segments: Record<string, string> = {};
  for (const f of flat) segments[f.block.id] = '';
  for (const id of created) segments[id] = '';
  for (const p of parts) {
    const body = p.lines.join('\n').replace(/\s+$/, '');
    segments[p.id] = segments[p.id] ? `${segments[p.id]}\n${body}` : body;
  }
  const pre = preamble.join('\n').replace(/^\s+|\s+$/g, '');
  if (pre) {
    const first = parts[0]?.id ?? flat[0]?.block.id;
    if (first) segments[first] = segments[first] ? `${pre}\n${segments[first]}` : pre;
  }

  const changed = Object.keys(segments).filter((id) => (code.segments[id] ?? '') !== segments[id]);
  const blocks = { ...t.blocks };
  for (const id of changed) if (blocks[id]) blocks[id] = { ...blocks[id], codeEdited: true };
  return { tree: { ...t, blocks }, code: { segments }, changed, created };
}
