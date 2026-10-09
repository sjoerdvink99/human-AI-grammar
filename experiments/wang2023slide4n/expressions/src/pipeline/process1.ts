// Process 1: notebook_1 -> [tool extract] -> cell_features_1* -> [tool match] -> cell_relevance_1
import type { CellFeatures, CellRelevance, Notebook, RelevanceEdge } from "../types";

const PY_KEYWORDS = new Set(
  ("False None True and as assert async await break class continue def del elif else except finally for from " +
    "global if import in is lambda nonlocal not or pass raise return try while with yield match case print len range " +
    "str int float list dict set tuple enumerate zip sorted sum min max abs round open type isinstance super self").split(" "),
);

/** Remove comments and string literal contents so identifiers inside them are ignored. */
export function stripPython(code: string): string {
  return code
    .replace(/("""|''')[\s\S]*?\1/g, '""')
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, '""')
    .replace(/#.*$/gm, "")
    .replace(/^\s*[%!].*$/gm, ""); // IPython magics / shell
}

const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** [tool extract] notebook_1 -> cell_features_1* */
export function extractCellFeatures(notebook: Notebook): CellFeatures[] {
  return notebook.cells.map((cell, index) => {
    const base: CellFeatures = {
      cellId: cell.id, index, type: cell.type, defines: [], uses: [], imports: [], calls: [],
      outputKinds: cell.outputs.map((o) => o.kind), lineCount: cell.source.split("\n").length, headings: [],
    };
    if (cell.type === "markdown") {
      base.headings = [...cell.source.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1].trim());
      return base;
    }
    const code = stripPython(cell.source);
    const defines: string[] = [];
    const imports: string[] = [];
    for (const m of code.matchAll(/^\s*import\s+(.+)$/gm))
      for (const part of m[1].split(",")) {
        const [mod, alias] = part.trim().split(/\s+as\s+/);
        imports.push(mod.trim());
        defines.push((alias ?? mod.split(".")[0]).trim());
      }
    for (const m of code.matchAll(/^\s*from\s+([\w.]+)\s+import\s+\(?([^)\n]+)\)?/gm)) {
      imports.push(m[1]);
      for (const part of m[2].split(",")) {
        const [name, alias] = part.trim().split(/\s+as\s+/);
        if (name && name !== "*") defines.push((alias ?? name).trim());
      }
    }
    for (const m of code.matchAll(/^\s*(?:def|class)\s+(\w+)/gm)) defines.push(m[1]);
    for (const m of code.matchAll(/^\s*for\s+([\w\s,()]+?)\s+in\s/gm))
      defines.push(...m[1].split(/[\s,()]+/).filter(Boolean));
    for (const m of code.matchAll(/\bas\s+(\w+)\s*:/g)) defines.push(m[1]);
    // assignment targets: a = ..., a, b = ..., a += ..., a[...] = ..., a.attr = ...
    for (const m of code.matchAll(/^\s*([\w\s,.\[\]"'()]+?)\s*(?:[+\-*/%|&]|\/\/|\*\*)?=(?!=)/gm)) {
      const target = m[1];
      if (/^\s*(if|elif|while|return|def|class|for|with|assert)\b/.test(target)) continue;
      for (const t of target.split(",")) {
        const name = t.trim().match(/^\(?(\w+)/)?.[1];
        if (name && !/^\d/.test(name)) defines.push(name);
      }
    }
    const calls = uniq([...code.matchAll(/(\w+(?:\.\w+)*)\s*\(/g)].map((m) => m[1])).filter(
      (c) => !["if", "for", "while", "return", "def", "class", "print"].includes(c),
    );
    // "uses": identifiers that are read. Drop import lines, def/class names and plain assignment targets
    // (but keep subscript/attribute targets like df["x"] = ..., which read df).
    const readable = code
      .replace(/^\s*(?:from\s+\S+\s+)?import\s+.*$/gm, "")
      .replace(/^(\s*)(?:def|class)\s+\w+/gm, "$1")
      .replace(/^(\s*)[\w\s,()]+?\s*=(?!=)/gm, "$1");
    const idents = [...readable.matchAll(/(?<![.\w])([A-Za-z_]\w*)/g)].map((m) => m[1]);
    const augmented = [...code.matchAll(/^\s*(\w+)\s*(?:[+\-*/%|&]|\/\/|\*\*)=/gm)].map((m) => m[1]);
    const uses = uniq([...idents, ...augmented].filter((n) => !PY_KEYWORDS.has(n)));
    return { ...base, defines: uniq(defines), uses, imports: uniq(imports), calls };
  });
}

/** [tool match] cell_features_1* -> cell_relevance_1 (def-use dependency graph). */
export function matchCellRelevance(features: CellFeatures[]): CellRelevance {
  const edges: RelevanceEdge[] = [];
  const lastDef = new Map<string, string>(); // var -> cell id
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.type === "markdown") {
      const next = features.slice(i + 1).find((g) => g.type === "code");
      const nextMd = features.slice(i + 1).find((g) => g.type === "markdown");
      if (next && (!nextMd || nextMd.index > next.index))
        edges.push({ from: f.cellId, to: next.cellId, kind: "describes", vars: [] });
      continue;
    }
    const byCell = new Map<string, string[]>();
    for (const v of f.uses) {
      const src = lastDef.get(v);
      if (src && src !== f.cellId) byCell.set(src, [...(byCell.get(src) ?? []), v]);
    }
    for (const [src, vars] of byCell) edges.push({ from: src, to: f.cellId, kind: "data", vars });
    for (const d of f.defines) lastDef.set(d, f.cellId);
  }
  return { nodes: features.map((f) => f.cellId), edges };
}

/** Cells connected to `cellId` (both directions) — used to highlight related cells while selecting. */
export function relatedCells(rel: CellRelevance, cellId: string): Set<string> {
  const out = new Set<string>();
  for (const e of rel.edges) {
    if (e.from === cellId) out.add(e.to);
    if (e.to === cellId) out.add(e.from);
  }
  return out;
}
