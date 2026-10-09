// Node-link sketch of a narrative framework, with cluster themes as nodes.
import { frameworkLayout } from "../../../shared/slideLayout.ts";
import type { Framework } from "../../../shared/types.ts";

export const PALETTE = ["#2F6FDE", "#0E9F8E", "#D9822B", "#9B51E0", "#D64545"];

const FS = 0.3;
/** Greedy word wrap to at most 3 lines that fit width w (approximate glyph width 0.55em). */
function wrap(label: string, w: number): string[] {
  const max = Math.max(4, Math.floor((w - 0.2) / (FS * 0.55)));
  const lines: string[] = [];
  let cur = "";
  for (const word of label.split(/\s+/).filter(Boolean)) {
    if ((cur + " " + word).trim().length <= max) cur = (cur + " " + word).trim();
    else {
      if (cur) lines.push(cur);
      cur = word.length > max ? word.slice(0, max - 1) + "…" : word;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 3) return [...lines.slice(0, 2), lines[2].slice(0, max - 1) + "…"];
  return lines;
}

export function MiniDiagram({ framework, labels, height = 120 }: { framework: Framework; labels: string[]; height?: number }) {
  const W = 10;
  const H = 5;
  const { clusters, connectors } = frameworkLayout(framework, labels.length, { x: 0.15, y: 0.15, w: W - 0.3, h: H - 0.3 });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height }} role="img" aria-label={`${framework} framework diagram`}>
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#8A93A6" />
        </marker>
      </defs>
      {connectors.map((c, i) => (
        <line key={i} x1={c.from[0]} y1={c.from[1]} x2={c.to[0]} y2={c.to[1]} stroke="#8A93A6" strokeWidth={0.05}
          markerEnd={c.arrow ? "url(#arr)" : undefined} />
      ))}
      {clusters.map((b, i) => (
        <g key={i}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={0.15} fill="#F6F8FC" stroke={PALETTE[i % PALETTE.length]} strokeWidth={0.06} />
          {wrap(labels[i] ?? "", b.w).map((line, k, all) => (
            <text key={k} x={b.x + b.w / 2} y={b.y + b.h / 2 + (k - (all.length - 1) / 2) * FS * 1.2} fontSize={FS}
              textAnchor="middle" dominantBaseline="middle" fill={PALETTE[i % PALETTE.length]} fontWeight={700}>
              {line}
            </text>
          ))}
        </g>
      ))}
    </svg>
  );
}
