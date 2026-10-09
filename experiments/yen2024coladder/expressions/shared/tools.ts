// Deterministic tools (tool_1 in design.json): translate, compose, modify, extract.
import type {
  Change,
  Correspondence,
  DatasetInfo,
  LineRange,
  NodeOrigin,
  PromptNode,
  PromptTree,
  StepMapping,
} from "./types.ts";

// ---------------------------------------------------------------- tree helpers

let counter = 0;
export function newId(): string {
  counter += 1;
  return `n${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function makeNode(text: string, origin: NodeOrigin = "human", children: PromptNode[] = []): PromptNode {
  return { id: newId(), text, children, lines: [], origin, status: "edited" };
}

export function emptyTree(): PromptTree {
  return { root: { id: "root", text: "", children: [makeNode("")], lines: [], origin: "human", status: "synced" } };
}

export function cloneTree(tree: PromptTree): PromptTree {
  return structuredClone(tree);
}

export function walk(tree: PromptTree, fn: (node: PromptNode, path: string, parent: PromptNode) => void): void {
  const rec = (parent: PromptNode, prefix: string) => {
    parent.children.forEach((c, i) => {
      const path = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
      fn(c, path, parent);
      rec(c, path);
    });
  };
  rec(tree.root, "");
}

export function findNode(tree: PromptTree, id: string): PromptNode | null {
  if (id === "root") return tree.root;
  let found: PromptNode | null = null;
  walk(tree, (n) => {
    if (n.id === id) found = n;
  });
  return found;
}

export function findParent(tree: PromptTree, id: string): PromptNode | null {
  let found: PromptNode | null = null;
  walk(tree, (n, _p, parent) => {
    if (n.id === id) found = parent;
  });
  return found;
}

/** Numbered outline used inside model prompts. Node ids are included so models can refer to them. */
export function treeToOutline(tree: PromptTree, withIds = true): string {
  const out: string[] = [];
  walk(tree, (n, path) => {
    if (!n.text.trim()) return;
    const depth = path.split(".").length - 1;
    out.push(`${"  ".repeat(depth)}${path}. ${n.text.trim()}${withIds ? `  [id=${n.id}]` : ""}`);
  });
  return out.join("\n");
}

export function hasContent(tree: PromptTree): boolean {
  let any = false;
  walk(tree, (n) => {
    if (n.text.trim()) any = true;
  });
  return any;
}

// ---------------------------------------------------------------- P1 tool_1 translate

/** prompt_tree_1 (+ task, dataset) -> generation_prompt_1 */
export function translateTreeToPrompt(task: string, tree: PromptTree, dataset: DatasetInfo | null): string {
  const parts: string[] = [];
  parts.push(`TASK\n${task.trim() || "(no overall task given; follow the steps)"}`);
  parts.push(`STEPS (hierarchical; implement every step, in order)\n${treeToOutline(tree, false)}`);
  if (dataset) {
    parts.push(
      `DATA\nA pandas DataFrame named \`df\` is already loaded from "${dataset.name}" (${dataset.rows} rows).\n` +
        `Columns:\n${dataset.columns.map((c) => `- ${c.name} (${c.dtype}), e.g. ${c.example}`).join("\n")}\n` +
        `First rows:\n${dataset.head}`,
    );
  }
  parts.push(
    "CONVENTIONS\n" +
      "- Python 3, pandas as pd, numpy as np, matplotlib.pyplot as plt are available; import what you use.\n" +
      "- Do not load data from disk; use `df`.\n" +
      "- Create each chart in its own figure (plt.figure()/plt.subplots()); do not call plt.show() or savefig.\n" +
      "- Print short textual results with print().\n" +
      "- Precede the code for each step with a one-line comment naming the step.",
  );
  return parts.join("\n\n");
}

// ---------------------------------------------------------------- P2 tool_1 compose

/** prompt_tree_1 + step_mappings_1 -> prompt_tree_2: attach line ranges; add unmatched code steps as inferred nodes. */
export function composeMappings(tree: PromptTree, mappings: StepMapping[], codeLineCount: number): PromptTree {
  const next = cloneTree(tree);
  walk(next, (n) => {
    n.lines = [];
    n.status = "synced";
  });
  const unmatched: { m: StepMapping; range: LineRange }[] = [];
  // first pass: attach line ranges to the nodes they implement
  for (const m of mappings) {
    const range = clampRange({ start: m.startLine, end: m.endLine }, codeLineCount);
    if (!range) continue;
    const target = m.nodeId ? findNode(next, m.nodeId) : null;
    if (target && target.id !== "root") target.lines = mergeRanges([...target.lines, range]);
    else unmatched.push({ m, range });
  }
  // second pass: unmatched code segments become inferred steps, placed in line order
  for (const { m, range } of unmatched) {
    const parent = (m.parentId && findNode(next, m.parentId)) || next.root;
    const node = makeNode(m.step, "model-inferred");
    node.lines = [range];
    node.status = "synced";
    // insert in line order among siblings
    const idx = parent.children.findIndex((c) => (firstLine(c) ?? -1) > range.start);
    if (idx === -1) parent.children.push(node);
    else parent.children.splice(idx, 0, node);
  }
  // drop empty placeholder nodes
  const prune = (n: PromptNode) => {
    n.children = n.children.filter((c) => c.text.trim() || c.children.length);
    n.children.forEach(prune);
  };
  prune(next.root);
  return next;
}

/** smallest linked line in a node's subtree */
export function firstLine(node: PromptNode): number | null {
  const own = node.lines.map((r) => r.start);
  const kids = node.children.map(firstLine).filter((x): x is number => x !== null);
  const all = [...own, ...kids];
  return all.length ? Math.min(...all) : null;
}

export function clampRange(r: LineRange, lineCount: number): LineRange | null {
  const start = Math.max(1, Math.min(r.start, r.end));
  const end = Math.min(lineCount, Math.max(r.start, r.end));
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null;
  return { start, end };
}

export function mergeRanges(ranges: LineRange[]): LineRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: LineRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

// ---------------------------------------------------------------- line diff

export type DiffOp = { op: "same" | "del" | "add"; text: string; oldLine?: number; newLine?: number };

export function diffLines(a: string, b: string): DiffOp[] {
  const A = a.split("\n");
  const B = b.split("\n");
  const n = A.length;
  const m = B.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = A[i] === B[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      ops.push({ op: "same", text: A[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push({ op: "del", text: A[i], oldLine: i + 1 });
      i++;
    } else {
      ops.push({ op: "add", text: B[j], newLine: j + 1 });
      j++;
    }
  }
  while (i < n) ops.push({ op: "del", text: A[i], oldLine: ++i });
  while (j < m) ops.push({ op: "add", text: B[j], newLine: ++j });
  return ops;
}

interface Hunk {
  oldStart: number;
  newStart: number;
  removed: string[];
  added: string[];
  /** old line numbers removed */
  removedLines: number[];
  /** new line numbers added */
  addedLines: number[];
}

export function hunks(a: string, b: string): Hunk[] {
  const ops = diffLines(a, b);
  const out: Hunk[] = [];
  let cur: Hunk | null = null;
  let oldPos = 0;
  let newPos = 0;
  for (const o of ops) {
    if (o.op === "same") {
      oldPos = o.oldLine!;
      newPos = o.newLine!;
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur) cur = { oldStart: oldPos + 1, newStart: newPos + 1, removed: [], added: [], removedLines: [], addedLines: [] };
    if (o.op === "del") {
      cur.removed.push(o.text);
      cur.removedLines.push(o.oldLine!);
    } else {
      cur.added.push(o.text);
      cur.addedLines.push(o.newLine!);
    }
  }
  if (cur) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- P6 tool_1 modify

/**
 * code_3 -> code_4 edit applied to prompt_tree_4 -> prompt_tree_5.
 * Shifts each node's linked line ranges through the line diff. With `flagHumanEdits`, nodes whose
 * linked lines changed are flagged `code-changed` (or `orphaned`), and code added outside every
 * linked range becomes a new node marked as a manual code edit.
 */
export function updateTreeAfterCodeEdit(
  tree: PromptTree,
  oldCode: string,
  newCode: string,
  flagHumanEdits: boolean,
): PromptTree {
  const next = cloneTree(tree);
  const ops = diffLines(oldCode, newCode);
  const oldToNew = new Map<number, number>();
  for (const o of ops) if (o.op === "same") oldToNew.set(o.oldLine!, o.newLine!);
  const hs = hunks(oldCode, newCode);
  const newLineCount = newCode.split("\n").length;

  const coveredNew = new Set<number>();
  walk(next, (n) => {
    if (!n.lines.length) return;
    const mapped: LineRange[] = [];
    let touched = false;
    for (const r of n.lines) {
      const survivors: number[] = [];
      for (let l = r.start; l <= r.end; l++) {
        const nl = oldToNew.get(l);
        if (nl === undefined) touched = true;
        else survivors.push(nl);
      }
      if (!survivors.length) continue;
      let lo = Math.min(...survivors);
      let hi = Math.max(...survivors);
      // lines inserted strictly inside the range belong to it
      for (const h of hs) {
        if (h.added.length && h.oldStart > r.start && h.oldStart <= r.end) {
          touched = true;
          lo = Math.min(lo, ...h.addedLines);
          hi = Math.max(hi, ...h.addedLines);
        }
      }
      mapped.push({ start: lo, end: Math.min(hi, newLineCount) });
    }
    n.lines = mergeRanges(mapped);
    n.lines.forEach((r) => {
      for (let l = r.start; l <= r.end; l++) coveredNew.add(l);
    });
    if (flagHumanEdits) {
      if (!n.lines.length) n.status = "orphaned";
      else if (touched) n.status = "code-changed";
    }
  });

  if (flagHumanEdits) {
    for (const h of hs) {
      const added = h.addedLines.filter((l) => !coveredNew.has(l) && newCode.split("\n")[l - 1].trim());
      if (!added.length) continue;
      const node = makeNode(
        `Manual code edit (lines ${Math.min(...added)}–${Math.max(...added)}): ${newCode.split("\n")[added[0] - 1].trim().slice(0, 60)}`,
        "code-edit",
      );
      node.lines = [{ start: Math.min(...added), end: Math.max(...added) }];
      node.status = "code-changed";
      const idx = next.root.children.findIndex((c) => (firstLine(c) ?? -1) > node.lines[0].start);
      if (idx === -1) next.root.children.push(node);
      else next.root.children.splice(idx, 0, node);
    }
  }
  return next;
}

/** After a model rewrites code to match the tree, everything is in sync again. */
export function markSynced(tree: PromptTree): PromptTree {
  const next = cloneTree(tree);
  walk(next, (n) => {
    n.status = "synced";
  });
  return next;
}

// ---------------------------------------------------------------- P5 tool_1 translate

/** correspondences_1 -> highlight_view_1 data: line number -> explanation */
export function correspondencesToHighlights(corrs: Correspondence[], lineCount: number): Map<number, string> {
  const map = new Map<number, string>();
  for (const c of corrs) {
    const r = clampRange({ start: c.startLine, end: c.endLine }, lineCount);
    if (!r) continue;
    for (let l = r.start; l <= r.end; l++) map.set(l, c.explanation);
  }
  return map;
}

// ---------------------------------------------------------------- P9 tool_1 extract

/** prompt_tree_1 + code_1 + prompt_tree_5 + code_4 -> changes_1 */
export function extractChanges(treeA: PromptTree, codeA: string, treeB: PromptTree, codeB: string): Change[] {
  const changes: Change[] = [];
  const a = new Map<string, { text: string; path: string }>();
  const b = new Map<string, { text: string; path: string }>();
  walk(treeA, (n, path) => n.text.trim() && a.set(n.id, { text: n.text.trim(), path }));
  walk(treeB, (n, path) => n.text.trim() && b.set(n.id, { text: n.text.trim(), path }));
  for (const [id, nb] of b) {
    const na = a.get(id);
    if (!na) changes.push({ kind: "step-added", path: nb.path, after: nb.text });
    else if (na.text !== nb.text) changes.push({ kind: "step-edited", path: nb.path, before: na.text, after: nb.text });
  }
  for (const [id, na] of a) if (!b.has(id)) changes.push({ kind: "step-removed", path: na.path, before: na.text });
  for (const h of hunks(codeA, codeB))
    changes.push({ kind: "code-hunk", oldStart: h.oldStart, newStart: h.newStart, removed: h.removed, added: h.added });
  return changes;
}
