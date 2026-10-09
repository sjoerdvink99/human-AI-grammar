// r2 artifact graph — node-link editor. P1 [human compose] and P6 [human modify] happen here.
import { useEffect, useRef, useState } from "react";
import type { Graph, NodeRecord } from "./types";

const W = 150;
const H = 54;

interface Props {
  graph: Graph;
  onChange: (g: Graph) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  status: Record<string, NodeRecord["status"]>;
  readOnly?: boolean;
}

function makeId(label: string, taken: Set<string>): string {
  let base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "step";
  if (/^\d/.test(base)) base = "s_" + base;
  let id = base;
  let i = 2;
  while (taken.has(id)) id = `${base}_${i++}`;
  return id;
}

function wouldCycle(g: Graph, s: string, t: string): boolean {
  // is s reachable from t?
  const stack = [t];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === s) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    g.edges.filter((e) => e.source === n).forEach((e) => stack.push(e.target));
  }
  return false;
}

export function addStep(g: Graph, label: string, x?: number, y?: number): Graph {
  const id = makeId(label, new Set(g.nodes.map((n) => n.id)));
  const i = g.nodes.length;
  return {
    ...g,
    nodes: [...g.nodes, { id, label, spec: "", x: x ?? 40 + 180 * (i % 4), y: y ?? 40 + 100 * Math.floor(i / 4) }],
  };
}

export default function GraphEditor({ graph, onChange, selected, onSelect, status, readOnly }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [link, setLink] = useState<{ from: string; x: number; y: number } | null>(null);
  const [selEdge, setSelEdge] = useState<number | null>(null);
  const [warn, setWarn] = useState("");

  const pt = (e: React.MouseEvent | MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pos = (id: string) => {
    const n = graph.nodes.find((n) => n.id === id)!;
    return { x: n.x ?? 0, y: n.y ?? 0 };
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readOnly) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (selEdge !== null) {
        onChange({ ...graph, edges: graph.edges.filter((_, i) => i !== selEdge) });
        setSelEdge(null);
      } else if (selected) {
        onChange({
          nodes: graph.nodes.filter((n) => n.id !== selected),
          edges: graph.edges.filter((e) => e.source !== selected && e.target !== selected),
        });
        onSelect(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [graph, selected, selEdge, onChange, onSelect, readOnly]);

  const move = (e: React.MouseEvent) => {
    const p = pt(e);
    if (drag) {
      onChange({
        ...graph,
        nodes: graph.nodes.map((n) => (n.id === drag.id ? { ...n, x: Math.max(0, p.x - drag.dx), y: Math.max(0, p.y - drag.dy) } : n)),
      });
    } else if (link) setLink({ ...link, x: p.x, y: p.y });
  };

  const finishLink = (target: string) => {
    if (!link) return;
    const s = link.from;
    setLink(null);
    if (s === target) return;
    if (graph.edges.some((e) => e.source === s && e.target === target)) return;
    if (wouldCycle(graph, s, target)) {
      setWarn("That connection would create a cycle; the pipeline must stay acyclic.");
      setTimeout(() => setWarn(""), 3000);
      return;
    }
    onChange({ ...graph, edges: [...graph.edges, { source: s, target }] });
  };

  const maxX = Math.max(600, ...graph.nodes.map((n) => (n.x ?? 0) + W + 40));
  const maxY = Math.max(360, ...graph.nodes.map((n) => (n.y ?? 0) + H + 40));

  return (
    <div className="graph-wrap">
      {warn && <div className="warn floating">{warn}</div>}
      {graph.nodes.length === 0 && (
        <div className="empty-hint">
          Double-click the canvas (or use “+ Step”) to add analysis steps. Drag from a step’s ● handle to another step
          to connect them. Select and press Delete to remove.
        </div>
      )}
      <svg
        ref={svg}
        width={maxX}
        height={maxY}
        onMouseMove={move}
        onMouseUp={() => {
          setDrag(null);
          setLink(null);
        }}
        onMouseDown={(e) => {
          if (e.target === svg.current) {
            onSelect(null);
            setSelEdge(null);
          }
        }}
        onDoubleClick={(e) => {
          if (readOnly || e.target !== svg.current) return;
          const label = window.prompt("Step label (what should this step do?)");
          if (label?.trim()) {
            const p = pt(e);
            onChange(addStep(graph, label.trim(), p.x - W / 2, p.y - H / 2));
          }
        }}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill="#64748b" />
          </marker>
        </defs>
        {graph.edges.map((e, i) => {
          if (!graph.nodes.find((n) => n.id === e.source) || !graph.nodes.find((n) => n.id === e.target)) return null;
          const a = pos(e.source);
          const b = pos(e.target);
          const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
          const mx = (x1 + x2) / 2;
          return (
            <g key={i} onMouseDown={(ev) => { ev.stopPropagation(); setSelEdge(i); onSelect(null); }}>
              <path d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} stroke="transparent" strokeWidth={12} fill="none" />
              <path
                d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                stroke={selEdge === i ? "#2563eb" : "#64748b"}
                strokeWidth={selEdge === i ? 2.5 : 1.5}
                fill="none"
                markerEnd="url(#arrow)"
              />
            </g>
          );
        })}
        {link && (
          <line x1={pos(link.from).x + W} y1={pos(link.from).y + H / 2} x2={link.x} y2={link.y} stroke="#2563eb" strokeDasharray="4 3" />
        )}
        {graph.nodes.map((n) => {
          const st = status[n.id];
          return (
            <g
              key={n.id}
              transform={`translate(${n.x ?? 0},${n.y ?? 0})`}
              className={`node ${selected === n.id ? "sel" : ""} st-${st ?? "none"}`}
              onMouseDown={(e) => {
                e.stopPropagation();
                setSelEdge(null);
                onSelect(n.id);
                if (!readOnly) {
                  const p = pt(e);
                  setDrag({ id: n.id, dx: p.x - (n.x ?? 0), dy: p.y - (n.y ?? 0) });
                }
              }}
              onMouseUp={(e) => {
                if (link) {
                  e.stopPropagation();
                  finishLink(n.id);
                }
              }}
            >
              <rect width={W} height={H} rx={8} />
              <text x={10} y={22} className="node-label">
                {n.label.length > 20 ? n.label.slice(0, 19) + "…" : n.label}
              </text>
              <text x={10} y={40} className="node-sub">
                {n.id} {n.code ? "· code" : n.spec ? "· spec" : ""} {st ? `· ${st}` : ""}
              </text>
              {!readOnly && (
                <circle
                  cx={W}
                  cy={H / 2}
                  r={7}
                  className="port"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const p = pt(e);
                    setLink({ from: n.id, x: p.x, y: p.y });
                  }}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
