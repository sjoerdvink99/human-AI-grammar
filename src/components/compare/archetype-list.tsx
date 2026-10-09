import { ArchetypeSwatch, TurnGlyph } from "@/components/archetypes/archetype-marks";
import type { ArchetypeGroup, ArchetypeSummary } from "@/domain/analysis/archetypes";
import { archetypes } from "@/domain/grammar/archetypes";
import type { SystemEntry } from "@/domain/systems/types";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import { PanelHeading, ProcessList } from "./process-list";

const shapeLimit = 4;

const percent = (count: number, total: number) => `${total ? Math.round((count / total) * 100) : 0}%`;

function Shapes({ group }: { group: ArchetypeGroup }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {group.shapes.slice(0, shapeLimit).map((shape) => (
        <span key={shape.turns.join(" ")} className="inline-flex items-center gap-1.5">
          <TurnGlyph turns={shape.turns} />
          <span className="text-[11px] text-faint tabular-nums">{shape.count}</span>
        </span>
      ))}
      {group.shapes.length > shapeLimit && <span className="text-[11px] text-faint">+{group.shapes.length - shapeLimit} more</span>}
    </span>
  );
}

export function ArchetypeList({
  summary,
  selectedKey,
  onSelect,
}: {
  summary: ArchetypeSummary;
  selectedKey?: string;
  onSelect: (key: string | undefined) => void;
}) {
  const largest = Math.max(1, ...summary.groups.map((group) => group.refs.length));
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_3.5rem_4.5rem] gap-6 px-2 pb-2 text-[11px] text-faint">
        <span>Archetype</span>
        <span>Processes</span>
        <span className="text-right">Share</span>
        <span className="text-right">Systems</span>
      </div>
      {summary.groups.map((group) => {
        const { label, summary: description } = archetypes[group.key];
        const selected = group.key === selectedKey;
        return (
          <button
            key={group.key}
            type="button"
            onClick={() => onSelect(selected ? undefined : group.key)}
            className={cx(
              "grid w-full grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_3.5rem_4.5rem] items-center gap-6 border-t border-line px-2 py-3.5 text-left hover:bg-wash",
              selected && "bg-wash",
            )}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-[13.5px] font-medium">
                <ArchetypeSwatch archetype={group.key} />
                {label}
              </span>
              <span className="mt-0.5 block pl-[18px] text-xs text-muted">{description}</span>
              <span className="mt-2 block pl-[18px]">
                <Shapes group={group} />
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="h-2 rounded-sm bg-ink/70" style={{ width: `${(group.refs.length / largest) * 100}%` }} />
              <span className="text-xs text-muted tabular-nums">{group.refs.length}</span>
            </span>
            <span className="text-right text-xs text-muted tabular-nums">{percent(group.refs.length, summary.total)}</span>
            <span className="text-right text-xs text-muted tabular-nums">{group.systems}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ArchetypeListLegend() {
  return (
    <span className="inline-flex items-center gap-3 text-faint">
      <span className="inline-flex items-center gap-1.5">
        <TurnGlyph turns={["human", "model", "human"]} />
        turns: human, model
      </span>
      <span className="inline-flex items-center gap-1.5">
        <TurnGlyph turns={[]} />
        tools only
      </span>
    </span>
  );
}

export function ArchetypePanel({ group, total, entries }: { group?: ArchetypeGroup; total: number; entries: SystemEntry[] }) {
  if (!group) {
    return (
      <div className="space-y-2 text-xs text-muted">
        <PanelHeading title="Archetypes" />
        <p>Each process is reduced to the order in which humans and models take turns. Tools are left out and consecutive steps of one actor merge into one turn.</p>
        <p>That turn sequence places every process in one of seven archetypes, from fully automated to fully human-driven.</p>
        <p>Select an archetype to see its processes.</p>
      </div>
    );
  }
  const { label, summary, rule } = archetypes[group.key];
  return (
    <div>
      <PanelHeading
        title={
          <span className="flex items-center gap-2">
            <ArchetypeSwatch archetype={group.key} />
            {label}
          </span>
        }
        detail={`${plural(group.refs.length, "process", "processes")} (${percent(group.refs.length, total)}) in ${plural(group.systems, "system")}`}
      />
      <p className="mb-1 text-xs text-muted">{summary}</p>
      <p className="mb-4 font-mono text-[11px] text-faint">{rule}</p>
      <ProcessList entries={entries} items={group.refs} />
    </div>
  );
}
