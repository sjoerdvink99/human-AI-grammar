import { Fragment } from "react";
import { archetypeKeys, archetypePalette, archetypes, type ArchetypeCounts, type ArchetypeKey, type Turn } from "@/domain/grammar/archetypes";
import { cx } from "@/lib/cx";

const turnColors: Record<Turn | "tool", string> = {
  human: "var(--color-human)",
  model: "var(--color-model)",
  tool: "var(--color-tool)",
};

export function TurnGlyph({ turns }: { turns: Turn[] }) {
  const steps = turns.length ? turns : (["tool"] as const);
  return (
    <span className="inline-flex items-center" title={turns.length ? turns.join(" → ") : "tools only"}>
      {steps.map((turn, index) => (
        <Fragment key={index}>
          {index > 0 && <span className="h-px w-2 bg-line-strong" />}
          <span className="size-2 rounded-full" style={{ background: turnColors[turn] }} />
        </Fragment>
      ))}
    </span>
  );
}

export function ArchetypeSwatch({ archetype, className }: { archetype: ArchetypeKey; className?: string }) {
  return <span className={cx("inline-block size-2.5 shrink-0 rounded-sm", className)} style={{ background: archetypePalette[archetype] }} />;
}

export function ArchetypeTag({ archetype }: { archetype: ArchetypeKey }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted" title={archetypes[archetype].summary}>
      <ArchetypeSwatch archetype={archetype} className="size-2" />
      {archetypes[archetype].label}
    </span>
  );
}

export function ArchetypeLegend({ active, onHover }: { active?: ArchetypeKey; onHover?: (archetype: ArchetypeKey | undefined) => void }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-faint">
      {archetypeKeys.map((key) => (
        <span
          key={key}
          className={cx("inline-flex items-center gap-1.5 transition-opacity", active && active !== key && "opacity-40")}
          onMouseEnter={onHover && (() => onHover(key))}
          onMouseLeave={onHover && (() => onHover(undefined))}
        >
          <ArchetypeSwatch archetype={key} className="size-2" />
          {archetypes[key].label}
        </span>
      ))}
    </span>
  );
}

export function ArchetypeMix({ counts }: { counts: ArchetypeCounts }) {
  const total = archetypeKeys.reduce((sum, key) => sum + counts[key], 0);
  const present = archetypeKeys.filter((key) => counts[key] > 0);
  if (total === 0) return <span className="text-faint">—</span>;
  return (
    <div className="max-w-72">
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-sm">
        {present.map((key) => (
          <div key={key} title={`${archetypes[key].label}: ${counts[key]}`} style={{ flexGrow: counts[key], background: archetypePalette[key] }} />
        ))}
      </div>
      <ul className="mt-2 space-y-0.5 text-xs">
        {present
          .toSorted((a, b) => counts[b] - counts[a])
          .map((key) => (
            <li key={key} className="flex items-center gap-1.5">
              <ArchetypeSwatch archetype={key} className="size-2" />
              <span className="text-ink">{archetypes[key].label}</span>
              <span className="ml-auto text-muted tabular-nums">{counts[key]}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
