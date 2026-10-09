"use client";

import { useId, useState } from "react";
import { ActorLegend } from "@/components/compare/actor-strip";
import { actorInitial, actorPalette } from "@/components/compare/markers";
import { Section } from "@/components/ui/section";
import { loops } from "@/domain/grammar/features";
import type { Process } from "@/domain/grammar/types";
import type { Flow } from "@/domain/systems/flow";
import { cx } from "@/lib/cx";
import { processAnchor, processNumber } from "@/lib/format";
import { boxHeight, boxWidth, layoutFlow } from "./flow-layout";

const cell = { size: 14, gap: 2 };
// Room for the strip: the box less its padding (p-2.5) and the number column (1.375rem).
const stripRoom = boxWidth - 2 * 10 - 22;
const loopLift = 9;
const loopStep = 4;

// Loops nest: a loop that spans another is drawn one step higher.
function loopLevels(process: Process) {
  const placed: { step: number; to: number; level: number }[] = [];
  for (const loop of loops(process).sort((a, b) => a.step - a.to - (b.step - b.to))) {
    const below = placed.filter((other) => other.to <= loop.step && loop.to <= other.step);
    placed.push({ ...loop, level: below.length ? Math.max(...below.map((other) => other.level)) + 1 : 0 });
  }
  return placed;
}

function LoopMarker({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 6 6" refX={6} refY={3} markerWidth={4} markerHeight={4} orient="auto">
        <path d="M0,0 L6,3 L0,6 z" className="fill-faint" />
      </marker>
    </defs>
  );
}

const perRow = Math.floor((stripRoom + cell.gap) / (cell.size + cell.gap));

function stripLayout(process: Process) {
  const levels = loopLevels(process);
  const rows = Math.ceil(process.transforms.length / perRow);
  const lift = loopLift + Math.max(0, ...levels.map(({ level }) => level)) * loopStep;
  const rowGap = levels.length ? lift + 3 : cell.gap * 2;
  const rowY = (step: number) => Math.floor(step / perRow) * (cell.size + rowGap);
  const cellX = (step: number) => (step % perRow) * (cell.size + cell.gap);
  return { levels, rowY, cellX, height: rows * cell.size + (rows - 1) * rowGap };
}

function FlowStrip({ process }: { process: Process }) {
  const markerId = useId();
  const { levels, rowY, cellX, height } = stripLayout(process);
  const count = process.transforms.length;
  const width = cellX(Math.min(count, perRow) - 1) + cell.size;
  const center = (step: number) => cellX(step) + cell.size / 2;
  const loopPath = (step: number, to: number, level: number) => {
    const top = (y: number) => y - loopLift - level * loopStep;
    if (rowY(step) === rowY(to)) return `M${center(step)},${rowY(step) - 1.5} V${top(rowY(step))} H${center(to)} V${rowY(to) - 2}`;
    const margin = -4 - level * loopStep;
    return `M${center(step)},${rowY(step) - 1.5} V${top(rowY(step))} H${margin} V${top(rowY(to))} H${center(to)} V${rowY(to) - 2}`;
  };
  return (
    <svg width={width} height={height} className="block shrink-0 overflow-visible" aria-hidden>
      <LoopMarker id={markerId} />
      {process.transforms.map((transform, step) => (
        <g key={step}>
          <title>{`${transform.actor} ${transform.operation}`}</title>
          <rect x={cellX(step)} y={rowY(step)} width={cell.size} height={cell.size} rx={3} fill={actorPalette[transform.actor]} />
          <text
            x={center(step)}
            y={rowY(step) + cell.size / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={9}
            className="fill-white font-mono font-semibold"
          >
            {actorInitial(transform.actor)}
          </text>
        </g>
      ))}
      {levels.map(({ step, to, level }) => (
        <path key={`${step}-${to}`} d={loopPath(step, to, level)} fill="none" strokeWidth={1} markerEnd={`url(#${markerId})`} className="stroke-faint" />
      ))}
    </svg>
  );
}

export function FlowLegend({ flows }: { flows: Flow[] }) {
  const markerId = useId();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <ActorLegend />
      <span className="inline-flex items-center gap-1.5">
        <svg width={14} height={11} viewBox="0 -1 14 11" className="overflow-visible" aria-hidden>
          <LoopMarker id={markerId} />
          <path d="M13,10 V1 H2 V9.5" fill="none" strokeWidth={1} markerEnd={`url(#${markerId})`} className="stroke-faint" />
        </svg>
        loop
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width={16} height={6} viewBox="0 0 16 6" aria-hidden>
          <path d="M0,3 H11" strokeWidth={1.25} className="stroke-line-strong" />
          <path d="M10,0 L16,3 L10,6 z" className="fill-line-strong" />
        </svg>
        output starts process
      </span>
      {flows.some((flow) => flow.links.some((link) => link.back)) && (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 border-t border-dashed border-line-strong" />
          loops back
        </span>
      )}
    </span>
  );
}

export function FlowDiagram({
  flow,
  names,
  processes,
  anchor = processAnchor,
}: {
  flow: Flow;
  names: (string | null)[];
  processes: (Process | null)[];
  anchor?: (index: number) => string;
}) {
  const markerId = useId();
  const [active, setActive] = useState<number | null>(null);
  const wrapped = Math.max(0, ...processes.map((process) => (process ? stripLayout(process).height - cell.size : 0)));
  const nesting = Math.max(0, ...processes.flatMap((process) => (process ? loopLevels(process).map(({ level }) => level) : [])));
  const { width, height, boxes, strokes, boxHeight: rowHeight } = layoutFlow(flow, boxHeight + nesting * loopStep + wrapped);
  const related = (index: number) =>
    active === null ||
    index === active ||
    flow.dependencies.some((dep) => (dep.from === active && dep.to === index) || (dep.to === active && dep.from === index));
  const lit = (from: number, to: number) => active !== null && (from === active || to === active);
  // Lit strokes go last so they are drawn over the shared trunks.
  const ordered = [...strokes].sort((a, b) => Number(lit(a.from, a.to)) - Number(lit(b.from, b.to)));

  return (
    <div className="overflow-x-auto border-y border-line py-6">
      <div className="relative mx-auto" style={{ width, height }}>
        <svg width={width} height={height} className="absolute inset-0 overflow-visible" aria-hidden>
          <defs>
            {["base", "lit"].map((tone) => (
              <marker key={tone} id={`${markerId}-${tone}`} viewBox="0 0 6 6" refX={6} refY={3} markerWidth={6} markerHeight={6} orient="auto">
                <path d="M0,0 L6,3 L0,6 z" className={tone === "lit" ? "fill-ink" : "fill-line-strong"} />
              </marker>
            ))}
          </defs>
          {ordered.map(({ key, from, to, back, path }) => (
            <path
              key={key}
              d={path}
              fill="none"
              strokeWidth={1.25}
              strokeLinejoin="round"
              strokeDasharray={back ? "4 3" : undefined}
              markerEnd={`url(#${markerId}-${lit(from, to) ? "lit" : "base"})`}
              className={cx("transition-opacity", lit(from, to) ? "stroke-ink" : "stroke-line-strong", active !== null && !lit(from, to) && "opacity-30")}
            />
          ))}
        </svg>
        {boxes.map(({ index, x, y }) => {
          const process = processes[index];
          return (
            <a
              key={index}
              href={`#${anchor(index)}`}
              onMouseEnter={() => setActive(index)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
              title={names[index] ?? undefined}
              style={{ left: x, top: y, width: boxWidth, height: rowHeight }}
              className={cx(
                "absolute grid grid-cols-[1.375rem_minmax(0,1fr)] rounded border bg-white p-2.5 text-[12px] leading-[16.5px] transition-[opacity,border-color] focus-visible:outline-none",
                index === active ? "border-ink" : "border-line-strong",
                !related(index) && "opacity-30",
              )}
            >
              <span className="font-mono text-[11px] text-faint">{processNumber(index)}</span>
              <span className="flex min-h-0 flex-col justify-between">
                <span className="line-clamp-2 text-ink">{names[index] ?? "Untitled"}</span>
                {process && <FlowStrip process={process} />}
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

export function ProcessFlow({ flow, names, processes }: { flow: Flow; names: (string | null)[]; processes: (Process | null)[] }) {
  if (flow.dependencies.length === 0) return null;
  return (
    <Section title="Process flow" aside={<FlowLegend flows={[flow]} />}>
      <FlowDiagram flow={flow} names={names} processes={processes} />
    </Section>
  );
}
