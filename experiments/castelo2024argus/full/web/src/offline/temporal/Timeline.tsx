import type React from "react";
/**
 * model_timeline_1: timelines of object, action and step predictions with confidence
 * and detection coverage. Clicking/dragging selects timestamp_1 ([human select]).
 */
import * as d3 from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "../../../../shared/types.ts";
import { labelColor } from "../../common.tsx";

const LABEL_W = 170;
const ROW = 14;

export const stepColor = (step: number, n: number) => (step < 0 ? "#cfd5dc" : d3.interpolateViridis(0.1 + (0.85 * step) / Math.max(1, n - 1)));

export function Timeline({
  session,
  timestamp,
  setTimestamp,
  threshold,
}: {
  session: Session;
  timestamp: number;
  setTimestamp: (t: number) => void;
  threshold: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const { samples, inferences, task } = session;
  const tEnd = samples[samples.length - 1]?.t ?? 1;
  const x = d3.scaleLinear().domain([0, tEnd]).range([LABEL_W, width - 8]);
  const n = task.steps.length;

  /** each model cycle's output holds until the next cycle */
  const spans = useMemo(
    () => inferences.map((r, i) => ({ r, t0: r.t, t1: inferences[i + 1]?.t ?? tEnd })),
    [inferences, tEnd],
  );
  const actionRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of inferences) for (const a of r.actions) counts.set(a.action, (counts.get(a.action) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a]) => a);
  }, [inferences]);
  const truthSpans = useMemo(() => {
    const out: { t0: number; t1: number; step: number; err: boolean }[] = [];
    for (const s of samples) {
      const step = s.truth?.step ?? -1;
      const err = !!s.truth?.error;
      const last = out[out.length - 1];
      if (last && last.step === step && last.err === err) last.t1 = s.t;
      else out.push({ t0: s.t, t1: s.t, step, err });
    }
    return out;
  }, [samples]);

  type RowDef = { key: string; label: string; h: number; render: (y: number) => React.JSX.Element; group?: string };
  const rows: RowDef[] = [];
  rows.push({
    key: "coverage",
    label: "Model cycles (coverage)",
    h: ROW,
    group: "Coverage",
    render: (y) => (
      <g>
        <rect x={x(0)} y={y + 5} width={x(tEnd) - x(0)} height={4} fill="#e4e8ee" />
        {spans.map(({ r, t0, t1 }, i) => {
          const visible = r.objects.filter((o) => o.confidence >= threshold).length;
          const frac = task.objects.length ? visible / task.objects.length : 0;
          return <rect key={i} x={x(t0)} y={y + ROW - 1 - frac * (ROW - 2)} width={Math.max(1, x(t1) - x(t0) - 1)} height={frac * (ROW - 2)} fill="#76b7b2" />;
        })}
        {inferences.map((r, i) => (
          <line key={`c${i}`} x1={x(r.t)} x2={x(r.t)} y1={y} y2={y + ROW} stroke={r.failures.length ? "#e15759" : "#2c3e50"} strokeWidth={1} />
        ))}
      </g>
    ),
  });
  rows.push({
    key: "step",
    label: "Predicted step",
    h: ROW + 2,
    group: "Task step (model_3)",
    render: (y) => (
      <g>
        {spans.map(({ r, t0, t1 }, i) => (
          <g key={i}>
            <rect x={x(t0)} y={y} width={Math.max(1, x(t1) - x(t0))} height={ROW} fill={stepColor(r.taskState.step, n)} opacity={0.35 + 0.65 * (r.taskState.stepConfidences[r.taskState.step] ?? 0)} />
            {x(t1) - x(t0) > 12 && (
              <text x={x(t0) + 3} y={y + 11} fontSize={10} fill="#fff">
                {r.taskState.step + 1}
              </text>
            )}
          </g>
        ))}
      </g>
    ),
  });
  rows.push({
    key: "truth",
    label: "Simulator truth step",
    h: ROW + 2,
    render: (y) => (
      <g>
        {truthSpans.map((s, i) => (
          <rect key={i} x={x(s.t0)} y={y + 3} width={Math.max(1, x(s.t1) - x(s.t0))} height={ROW - 6} fill={stepColor(s.step, n)} opacity={0.7} />
        ))}
      </g>
    ),
  });
  rows.push({
    key: "conf",
    label: "Step confidence",
    h: 30,
    render: (y) => {
      const yy = d3.scaleLinear().domain([0, 1]).range([y + 28, y + 2]);
      const line = d3
        .line<(typeof spans)[number]>()
        .x((d) => x(d.t0))
        .y((d) => yy(d.r.taskState.stepConfidences[d.r.taskState.step] ?? 0))
        .curve(d3.curveStepAfter);
      return (
        <g>
          <rect x={x(0)} y={y + 2} width={x(tEnd) - x(0)} height={26} fill="#f6f8fa" />
          <line x1={x(0)} x2={x(tEnd)} y1={yy(threshold)} y2={yy(threshold)} stroke="#e15759" strokeDasharray="3 3" />
          <path d={line(spans) ?? ""} fill="none" stroke="#2c3e50" strokeWidth={1.5} />
        </g>
      );
    },
  });
  rows.push({
    key: "errors",
    label: "Errors (pred. ▲ / truth ■)",
    h: ROW,
    render: (y) => (
      <g>
        {truthSpans.filter((s) => s.err).map((s, i) => (
          <rect key={`t${i}`} x={x(s.t0)} y={y + 8} width={Math.max(1, x(s.t1) - x(s.t0))} height={4} fill="#f4a3a5" />
        ))}
        {spans
          .filter(({ r }) => r.taskState.error.detected)
          .map(({ r, t0 }, i) => (
            <path key={i} d={`M${x(t0)},${y + 1} l5,8 l-10,0 z`} fill="#e15759">
              <title>{r.taskState.error.message}</title>
            </path>
          ))}
      </g>
    ),
  });
  actionRows.forEach((a, k) =>
    rows.push({
      key: `a-${a}`,
      label: a,
      h: ROW,
      group: k === 0 ? "Actions (model_2)" : undefined,
      render: (y) => (
        <g>
          {spans.map(({ r, t0, t1 }, i) => {
            const d = r.actions.find((x) => x.action === a);
            if (!d) return null;
            const vis = d.confidence >= threshold;
            return <rect key={i} x={x(t0)} y={y + 2} width={Math.max(1, x(t1) - x(t0) - 1)} height={ROW - 4} fill={vis ? "#f28e2b" : "#d9dde3"} opacity={vis ? 0.25 + 0.75 * d.confidence : 0.8} />;
          })}
        </g>
      ),
    }),
  );
  task.objects.forEach((o, k) =>
    rows.push({
      key: `o-${o}`,
      label: o,
      h: ROW,
      group: k === 0 ? "Objects (model_1)" : undefined,
      render: (y) => (
        <g>
          {spans.map(({ r, t0, t1 }, i) => {
            const d = r.objects.filter((x) => x.label === o).sort((p, q) => q.confidence - p.confidence)[0];
            if (!d) return null;
            const vis = d.confidence >= threshold;
            return (
              <rect key={i} x={x(t0)} y={y + 2} width={Math.max(1, x(t1) - x(t0) - 1)} height={ROW - 4} fill={vis ? labelColor(o, task.objects) : "#d9dde3"} opacity={vis ? 0.25 + 0.75 * d.confidence : 0.8}>
                <title>
                  {o} {d.confidence.toFixed(2)}
                </title>
              </rect>
            );
          })}
        </g>
      ),
    }),
  );

  let yAcc = 18;
  const laid = rows.map((r) => {
    const groupGap = r.group ? 16 : 0;
    yAcc += groupGap;
    const y = yAcc;
    yAcc += r.h + 2;
    return { ...r, y, groupY: r.group ? y - 4 : null };
  });
  const H = yAcc + 4;

  const dragging = useRef(false);
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < LABEL_W - 4) return;
    setTimestamp(Math.max(0, Math.min(tEnd, x.invert(px))));
  };

  return (
    <div ref={wrap} className="timeline">
      <svg
        width={width}
        height={H}
        onMouseDown={(e) => {
          dragging.current = true;
          pick(e);
        }}
        onMouseMove={(e) => dragging.current && pick(e)}
        onMouseUp={() => (dragging.current = false)}
        onMouseLeave={() => (dragging.current = false)}
      >
        {x.ticks(10).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={12} y2={H} stroke="#eef1f4" />
            <text x={x(t)} y={10} fontSize={9} textAnchor="middle" fill="#667">
              {(t / 1000).toFixed(0)}s
            </text>
          </g>
        ))}
        {laid.map((r) => (
          <g key={r.key}>
            {r.groupY !== null && (
              <text x={4} y={r.groupY} fontSize={10} fontWeight={700} fill="#334">
                {r.group}
              </text>
            )}
            <text x={LABEL_W - 6} y={r.y + Math.min(r.h, ROW) - 3} fontSize={10} textAnchor="end" fill="#445">
              {r.label.length > 28 ? r.label.slice(0, 27) + "…" : r.label}
            </text>
            {r.render(r.y)}
          </g>
        ))}
        <line x1={x(timestamp)} x2={x(timestamp)} y1={12} y2={H} stroke="#e15759" strokeWidth={2} pointerEvents="none" />
      </svg>
    </div>
  );
}
