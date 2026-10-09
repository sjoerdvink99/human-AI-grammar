// Node-link rendering of an `artifact graph` (r5, r7, r9) with dagre layout.
import dagre from "@dagrejs/dagre";
import { useMemo, useState } from "react";
import type { Flowchart, FlowNode, NodeKind } from "../shared/types";

interface Props {
  flowchart: Flowchart;
  direction?: "TB" | "LR";
  selectedIds?: Set<string>;
  highlightIds?: Set<string>;
  onNodeClick?: (id: string, additive: boolean) => void;
  compact?: boolean; // thumbnails
  emptyText?: string;
}

const KIND_FILL: Record<NodeKind, string> = {
  start: "#dcfce7",
  end: "#fee2e2",
  process: "#eff6ff",
  decision: "#fef9c3",
  loop: "#f3e8ff",
  io: "#e0f2fe",
  call: "#f1f5f9",
  group: "#fff7ed",
};

function wrap(text: string, width: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > width && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

interface Laid {
  node: FlowNode;
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
}

export function layoutFlowchart(fc: Flowchart, direction: "TB" | "LR") {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: direction, nodesep: 28, ranksep: 42, marginx: 16, marginy: 16 });
  g.setDefaultEdgeLabel(() => ({}));
  const info = new Map<string, { lines: string[]; w: number; h: number }>();
  for (const n of fc.nodes) {
    const lines = wrap(n.label + (n.kind === "group" && n.members ? ` (${n.members.length})` : ""), 22);
    const longest = Math.max(...lines.map((l) => l.length), 4);
    let w = Math.max(90, longest * 7.2 + 28);
    let h = lines.length * 15 + 20;
    if (n.kind === "decision") {
      w += 40;
      h += 24;
    }
    info.set(n.id, { lines, w, h });
    g.setNode(n.id, { width: w, height: h });
  }
  fc.edges.forEach((e, i) => g.setEdge(e.source, e.target, { label: e.label, width: e.label ? e.label.length * 6.5 : 0, height: e.label ? 14 : 0 }, `e${i}`));
  dagre.layout(g);
  const nodes: Laid[] = fc.nodes.map((n) => {
    const p = g.node(n.id);
    const i = info.get(n.id)!;
    return { node: n, x: p.x, y: p.y, w: i.w, h: i.h, lines: i.lines };
  });
  const edges = fc.edges.map((e, i) => {
    const ed = g.edge({ v: e.source, w: e.target, name: `e${i}` });
    return { edge: e, points: ed?.points ?? [], lx: ed?.x, ly: ed?.y };
  });
  const gg = g.graph();
  return { nodes, edges, width: gg.width ?? 100, height: gg.height ?? 100 };
}

function Shape({ l, stroke, strokeWidth }: { l: Laid; stroke: string; strokeWidth: number }) {
  const { x, y, w, h, node } = l;
  const fill = KIND_FILL[node.kind];
  const common = { fill, stroke, strokeWidth };
  switch (node.kind) {
    case "start":
    case "end":
      return <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2} {...common} />;
    case "decision":
      return <polygon points={`${x},${y - h / 2} ${x + w / 2},${y} ${x},${y + h / 2} ${x - w / 2},${y}`} {...common} />;
    case "io": {
      const s = 10;
      return (
        <polygon
          points={`${x - w / 2 + s},${y - h / 2} ${x + w / 2},${y - h / 2} ${x + w / 2 - s},${y + h / 2} ${x - w / 2},${y + h / 2}`}
          {...common}
        />
      );
    }
    case "loop": {
      const s = 12;
      return (
        <polygon
          points={`${x - w / 2 + s},${y - h / 2} ${x + w / 2 - s},${y - h / 2} ${x + w / 2},${y} ${x + w / 2 - s},${y + h / 2} ${x - w / 2 + s},${y + h / 2} ${x - w / 2},${y}`}
          {...common}
        />
      );
    }
    case "call":
      return (
        <g>
          <rect x={x - w / 2} y={y - h / 2} width={w} height={h} {...common} />
          <line x1={x - w / 2 + 7} x2={x - w / 2 + 7} y1={y - h / 2} y2={y + h / 2} stroke={stroke} />
          <line x1={x + w / 2 - 7} x2={x + w / 2 - 7} y1={y - h / 2} y2={y + h / 2} stroke={stroke} />
        </g>
      );
    case "group":
      return <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={6} strokeDasharray="5 3" {...common} />;
    default:
      return <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={4} {...common} />;
  }
}

export function GraphView({ flowchart, direction = "TB", selectedIds, highlightIds, onNodeClick, compact, emptyText }: Props) {
  const layout = useMemo(() => layoutFlowchart(flowchart, direction), [flowchart, direction]);
  const [zoom, setZoom] = useState<number | null>(null); // null = fit to width
  const [hover, setHover] = useState<FlowNode | null>(null);

  if (!flowchart.nodes.length)
    return <div className="graph-empty">{emptyText ?? "No flowchart yet."}</div>;

  const markerId = compact ? "arrow-c" : "arrow";
  const svg = (
    <svg
      width={compact || zoom === null ? "100%" : layout.width * zoom}
      height={compact ? "100%" : zoom === null ? undefined : layout.height * zoom}
      style={!compact && zoom === null ? { maxWidth: Math.max(layout.width, 0) * 1.5 } : undefined}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMidYMin meet"
      className="graph-svg"
    >
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#64748b" />
        </marker>
      </defs>
      {layout.edges.map(({ edge, points, lx, ly }, i) => (
        <g key={i}>
          <polyline
            points={points.map((p: { x: number; y: number }) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="#94a3b8"
            strokeWidth={1.4}
            markerEnd={`url(#${markerId})`}
          />
          {edge.label && !compact && lx !== undefined && (
            <text x={lx} y={(ly ?? 0) + 4} className="edge-label" textAnchor="middle">
              {edge.label}
            </text>
          )}
        </g>
      ))}
      {layout.nodes.map((l) => {
        const sel = selectedIds?.has(l.node.id);
        const hi = highlightIds?.has(l.node.id);
        const stroke = sel ? "#2563eb" : hi ? "#ea580c" : "#475569";
        return (
          <g
            key={l.node.id}
            className={onNodeClick ? "node clickable" : "node"}
            onClick={(e) => onNodeClick?.(l.node.id, e.shiftKey || e.metaKey || e.ctrlKey)}
            onMouseEnter={() => setHover(l.node)}
            onMouseLeave={() => setHover(null)}
          >
            {hi && <rect x={l.x - l.w / 2 - 6} y={l.y - l.h / 2 - 6} width={l.w + 12} height={l.h + 12} rx={8} fill="#fed7aa" opacity={0.6} />}
            <Shape l={l} stroke={stroke} strokeWidth={sel || hi ? 2.5 : 1.2} />
            {l.lines.map((line, j) => (
              <text key={j} x={l.x} y={l.y - ((l.lines.length - 1) * 15) / 2 + j * 15 + 4} textAnchor="middle" className="node-label">
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );

  if (compact) return <div className="graph-compact">{svg}</div>;
  return (
    <div className="graph-wrap">
      <div className="graph-toolbar">
        <button onClick={() => setZoom((z) => Math.max(0.3, (z ?? 1) - 0.15))}>−</button>
        <span>{zoom === null ? "fit" : `${Math.round(zoom * 100)}%`}</span>
        <button onClick={() => setZoom((z) => Math.min(2.5, (z ?? 1) + 0.15))}>+</button>
        <button onClick={() => setZoom(null)}>fit</button>
        <button onClick={() => setZoom(1)}>100%</button>
      </div>
      <div className="graph-scroll">{svg}</div>
      {hover && (
        <div className="node-tooltip">
          <div>
            <b>{hover.label}</b> <span className="muted">· {hover.kind} · {hover.id}</span>
          </div>
          {hover.code && <pre>{hover.code}</pre>}
        </div>
      )}
    </div>
  );
}
