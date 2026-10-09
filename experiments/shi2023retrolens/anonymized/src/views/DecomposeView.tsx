// Process 3: (r5_1 flowchart) + (r1_1 code) + (r4_1 complexity) -> [human decompose] -> (r9_1 partGraph) + (r10_1 codeParts)*
import { useEffect, useMemo, useState } from "react";
import { CodeBlock, highlight } from "../components/CodeEditor";
import { GraphView } from "../components/GraphView";
import type { CodePart, Flowchart } from "../shared/types";
import type { AppState } from "../state";

interface DecompState {
  splits: number[]; // 1-based line numbers that start a new part (line 1 is implicit)
  names: Record<number, string>; // keyed by start line
  edges: string[] | null; // "startA>startB"; null = default sequential edges
}

const KEY = "code-flowchart-decompose-v1";

export function DecomposeView({ app }: { app: AppState }) {
  const lines = useMemo(() => app.code.split("\n"), [app.code]);
  const [d, setD] = useState<DecompState>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "") as DecompState;
    } catch {
      return { splits: [], names: {}, edges: null };
    }
  });
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(d)), [d]);

  const starts = useMemo(() => [1, ...d.splits.filter((s) => s > 1 && s <= lines.length)].sort((a, b) => a - b), [d.splits, lines.length]);

  // r10*: code parts
  const parts: CodePart[] = useMemo(
    () =>
      starts.map((s, i) => {
        const end = i + 1 < starts.length ? starts[i + 1] - 1 : lines.length;
        return { id: `part_${s}`, name: d.names[s] || `Part ${i + 1}`, startLine: s, endLine: end, code: lines.slice(s - 1, end).join("\n") };
      }),
    [starts, lines, d.names],
  );

  // r9: graph of parts; edges are the human's (default: sequential until the user edits)
  const partGraph: Flowchart = useMemo(() => {
    const ids = new Set(parts.map((p) => p.id));
    const edgeKeys = d.edges ?? parts.slice(1).map((p, i) => `${parts[i].id}>${p.id}`);
    return {
      title: "Program parts",
      nodes: parts.map((p) => ({ id: p.id, kind: "process" as const, label: `${p.name} (L${p.startLine}–${p.endLine})`, code: p.code })),
      edges: edgeKeys
        .map((k) => k.split(">"))
        .filter(([a, b]) => ids.has(a) && ids.has(b))
        .map(([source, target]) => ({ source, target })),
    };
  }, [parts, d.edges]);

  const toggleSplit = (line: number) => {
    if (line === 1) return;
    setD((p) => ({ ...p, splits: p.splits.includes(line) ? p.splits.filter((x) => x !== line) : [...p.splits, line] }));
  };

  const onPartClick = (id: string) => {
    if (!connectFrom) return setConnectFrom(id);
    if (connectFrom !== id) {
      const key = `${connectFrom}>${id}`;
      const current = partGraph.edges.map((e) => `${e.source}>${e.target}`);
      setD((p) => ({ ...p, edges: current.includes(key) ? current.filter((k) => k !== key) : [...current, key] }));
    }
    setConnectFrom(null);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ partGraph, codeParts: parts }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "decomposition.json";
    a.click();
  };

  const partIndexOfLine = (ln: number) => starts.filter((s) => s <= ln).length - 1;

  return (
    <div className="decompose">
      <div className="pane">
        <div className="pane-head">
          <h3>Code</h3>
          <span className="muted small">click a line to start a new part there</span>
        </div>
        <div className="line-list">
          {lines.map((l, i) => {
            const ln = i + 1;
            const isStart = starts.includes(ln);
            return (
              <div key={i} className={`line part-${partIndexOfLine(ln) % 6} ${isStart && ln > 1 ? "split" : ""}`} onClick={() => toggleSplit(ln)}>
                <span className="ln">{ln}</span>
                <code dangerouslySetInnerHTML={{ __html: highlight(l, app.analysis.language) || "&nbsp;" }} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="pane">
        <div className="pane-head">
          <h3>Part graph</h3>
          <span className="muted small">{connectFrom ? `connect ${connectFrom} → … (click target)` : "click a part, then another, to add/remove an edge"}</span>
          <button onClick={() => setD((p) => ({ ...p, edges: null }))}>reset edges</button>
          <button onClick={exportJson}>export</button>
        </div>
        <GraphView flowchart={partGraph} selectedIds={new Set(connectFrom ? [connectFrom] : [])} onNodeClick={onPartClick} />
      </div>

      <div className="pane side">
        <div className="pane-head">
          <h3>Context</h3>
        </div>
        <div className="chip-row">
          <span className={`chip tier tier-${app.analysis.complexity}`}>complexity: {app.analysis.complexity}</span>
          <span className="chip">{parts.length} parts</span>
        </div>
        <div className="ref-graph">
          <div className="muted small">Starting flowchart (r5_1)</div>
          <GraphView flowchart={app.startFlowchart} compact emptyText="No starting flowchart was imported." />
        </div>
        <h3>Parts</h3>
        {parts.map((p, i) => (
          <div key={p.id} className={`part-card part-${i % 6}`}>
            <input value={d.names[p.startLine] ?? ""} placeholder={`Part ${i + 1}`} onChange={(e) => setD((s) => ({ ...s, names: { ...s.names, [p.startLine]: e.target.value } }))} />
            <span className="muted small">
              lines {p.startLine}–{p.endLine}
            </span>
            <CodeBlock code={p.code} language={app.analysis.language} />
          </div>
        ))}
      </div>
    </div>
  );
}
