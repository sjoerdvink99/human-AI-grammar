"use client";

import { useState, type MouseEvent } from "react";
import { ArchetypeTag } from "@/components/archetypes/archetype-marks";
import { Tooltip } from "@/components/compare/tooltip";
import { useWidth } from "@/components/compare/use-width";
import type { ArchetypeRegion } from "@/domain/analysis/archetype-regions";
import { archetypePalette, archetypes, type ArchetypeKey } from "@/domain/grammar/archetypes";
import type { PlacedProcess } from "@/domain/systems/embedding";
import { labelWidth, spreadLabels } from "./label-layout";

interface Position {
  x: number;
  y: number;
}

const padding = 16;
const hitRadius = 14;

export function ProcessMap({
  points,
  isActive,
  highlighted,
  regions = [],
  resolution = 1,
  focus,
  height,
  label,
  onSelect,
}: {
  points: PlacedProcess[];
  isActive: (point: PlacedProcess) => boolean;
  highlighted?: ReadonlySet<string>;
  regions?: ArchetypeRegion[];
  resolution?: number;
  focus?: ArchetypeKey;
  height: number;
  label: string;
  onSelect?: (point: PlacedProcess | undefined) => void;
}) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState<PlacedProcess>();

  const size = Math.max(0, Math.min(width, height) - padding * 2);
  const left = (width - size) / 2;
  const top = (height - size) / 2;
  const place = (point: Position): Position => ({ x: left + point.x * size, y: top + point.y * size });

  const active = points.filter(isActive);
  const muted = points.filter((point) => !isActive(point));
  const emphasized = (point: PlacedProcess) => highlighted?.has(point.key) ?? false;
  const ordered = [...active.filter((point) => !emphasized(point)), ...active.filter(emphasized)];
  const fade = (archetype: ArchetypeKey) => (focus && focus !== archetype ? 0.12 : 1);

  const pointAt = (event: MouseEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const cursor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    let best: PlacedProcess | undefined;
    let distance = hitRadius;
    for (const point of [...muted, ...ordered]) {
      const { x, y } = place(point);
      const gap = Math.hypot(x - cursor.x, y - cursor.y);
      if (gap <= distance) [best, distance] = [point, gap];
    }
    return best;
  };

  const tip = hovered && place(hovered);
  const cell = size / resolution;
  const shown = regions.filter((region) => !focus || region.archetype === focus);
  const texts = shown.map(({ archetype, peak }) => ({ archetype, text: archetypes[archetype].label, ...place(peak) }));
  const spread = spreadLabels(texts.map(({ x, y, text }) => ({ x, y, width: labelWidth(text) })));

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          className={onSelect ? "cursor-pointer" : undefined}
          onMouseMove={(event) => setHovered(pointAt(event))}
          onMouseLeave={() => setHovered(undefined)}
          onClick={(event) => onSelect?.(pointAt(event))}
        >
          {shown.map((region) => (
            <g key={region.archetype} fill={archetypePalette[region.archetype]}>
              {region.cells.map(({ column, row, lift }) => (
                <rect
                  key={`${column}-${row}`}
                  x={left + column * cell}
                  y={top + row * cell}
                  width={cell}
                  height={cell}
                  fillOpacity={Math.min(0.32, 0.06 + lift * 0.04)}
                />
              ))}
            </g>
          ))}
          {muted.map((point) => {
            const { x, y } = place(point);
            return <circle key={point.key} cx={x} cy={y} r={2.5} fill="var(--color-line)" />;
          })}
          {ordered.map((point) => {
            const { x, y } = place(point);
            const strong = emphasized(point);
            return (
              <circle
                key={point.key}
                cx={x}
                cy={y}
                r={strong ? 5 : 3.5}
                fill={archetypePalette[point.archetype]}
                fillOpacity={fade(point.archetype)}
                stroke={strong ? "var(--color-ink)" : "#ffffff"}
                strokeOpacity={fade(point.archetype)}
                strokeWidth={strong ? 1.5 : 1}
              />
            );
          })}
          {texts.map(({ archetype, text, x }, index) => (
            <text
              key={archetype}
              x={x}
              y={spread[index].y}
              textAnchor="middle"
              dominantBaseline="middle"
              className="pointer-events-none fill-ink text-[11px] font-semibold"
              stroke="#ffffff"
              strokeWidth={4}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {text}
            </text>
          ))}
          {tip && <circle cx={tip.x} cy={tip.y} r={7.5} fill="none" stroke="var(--color-ink)" strokeWidth={1.5} pointerEvents="none" />}
        </svg>
      )}
      {hovered && tip && (
        <Tooltip x={tip.x} y={tip.y} flip={tip.x > width / 2}>
          <p className="font-medium text-ink">{hovered.name}</p>
          <p className="text-muted">{hovered.entry.name}</p>
          <p className="mt-1">
            <ArchetypeTag archetype={hovered.archetype} />
          </p>
        </Tooltip>
      )}
    </div>
  );
}
