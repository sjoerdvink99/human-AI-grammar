// model_timeline: one row per detected object / action / task step.
// Clicking or dragging on it is the [human select] of a timestamp.
import { useRef } from "react";
import type { TimelineTrack } from "../../shared/types.ts";
import { labelColor } from "../../shared/tools.ts";
import { fmtTime } from "../api.ts";

const ROW = 16;
const LABEL_W = 190;

export function ModelTimeline({ tracks, duration, t, onSelect }: { tracks: TimelineTrack[]; duration: number; t: number; onSelect: (t: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const width = 1000;
  const plotW = width - LABEL_W - 10;
  const x = (s: number) => LABEL_W + (s / Math.max(duration, 0.001)) * plotW;
  const groups: TimelineTrack["group"][] = ["step", "action", "object"];
  const rows: ({ kind: "header"; group: string } | { kind: "track"; track: TimelineTrack })[] = [];
  for (const g of groups) {
    const ts = tracks.filter((tr) => tr.group === g);
    if (!ts.length) continue;
    rows.push({ kind: "header", group: g });
    ts.forEach((track) => rows.push({ kind: "track", track }));
  }
  const height = 22 + rows.length * ROW;

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * width;
    if (px < LABEL_W) return;
    onSelect(Math.max(0, Math.min(duration, ((px - LABEL_W) / plotW) * duration)));
  };

  const ticks: number[] = [];
  const stepT = duration > 120 ? 30 : duration > 40 ? 10 : 5;
  for (let s = 0; s <= duration; s += stepT) ticks.push(s);

  if (!tracks.length) return <p className="muted">No model predictions were recorded in this session (perception was off).</p>;
  return (
    <svg
      ref={ref}
      className="timeline"
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); pick(e); }}
      onPointerMove={(e) => e.buttons === 1 && pick(e)}
    >
      {ticks.map((s) => (
        <g key={s}>
          <line x1={x(s)} x2={x(s)} y1={14} y2={height} stroke="#2c333b" />
          <text x={x(s)} y={10} fontSize={9} fill="#8a96a3" textAnchor="middle">{fmtTime(s).replace(/\.\d$/, "")}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const y = 18 + i * ROW;
        if (r.kind === "header")
          return (
            <text key={`h${i}`} x={4} y={y + 11} fontSize={10} fontWeight={700} fill="#c9d3dd" style={{ textTransform: "uppercase" }}>
              {r.group === "step" ? "task state" : r.group + "s"}
            </text>
          );
        const c = labelColor(r.track.label);
        return (
          <g key={`${r.track.group}:${r.track.label}`}>
            <text x={14} y={y + 11} fontSize={10} fill="#aab5c0">
              {r.track.label.length > 30 ? r.track.label.slice(0, 29) + "…" : r.track.label}
              <title>{r.track.label}</title>
            </text>
            {r.track.segments.map((sg, k) => (
              <rect key={k} x={x(sg.start)} y={y + 2} width={Math.max(1, x(sg.end) - x(sg.start))} height={ROW - 4} fill={c} fillOpacity={0.2 + 0.8 * sg.confidence} rx={2}>
                <title>{`${r.track.label}: ${fmtTime(sg.start)}–${fmtTime(sg.end)}, confidence ${Math.round(sg.confidence * 100)}%`}</title>
              </rect>
            ))}
          </g>
        );
      })}
      <line x1={x(t)} x2={x(t)} y1={12} y2={height} stroke="#00e5ff" strokeWidth={2} pointerEvents="none" />
    </svg>
  );
}
