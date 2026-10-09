"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArchetypeLegend } from "@/components/archetypes/archetype-marks";
import { useSimilarSearch } from "@/components/map/use-similar-search";
import { FilterBar } from "@/components/systems/filter-bar";
import { Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty-state";
import { archetypeSummary } from "@/domain/analysis/archetypes";
import { cellKey, flow, flowLevels, grid, motifs, parsedProcesses, type FlowLevel, type GridKind } from "@/domain/analysis/structure";
import type { ArchetypeKey } from "@/domain/grammar/archetypes";
import { placeProcesses, type EmbeddingMap } from "@/domain/systems/embedding";
import { buildFacets } from "@/domain/systems/facets";
import { filterEntries } from "@/domain/systems/filters";
import type { SystemRecord } from "@/domain/systems/types";
import { useEntries } from "@/components/systems/use-entries";
import { useSystemQuery } from "@/lib/use-url-state";
import { ActorLegend } from "./actor-strip";
import { ArchetypeList, ArchetypeListLegend, ArchetypePanel } from "./archetype-list";
import { EmbeddingMap as MapView, MapPanel, MapSearch } from "./embedding-view";
import { ExportMenu, type FigureSize } from "./export-menu";
import { FlowDiagram, FlowPanel } from "./flow-diagram";
import { GapLegend, GapMatrix, GapPanel, gridCellKey } from "./gap-matrix";
import { MotifList, MotifPanel, motifLimit } from "./motif-list";
import { ProcessStrips, StripPanel, stripSortLabels, stripSorts, systemStrips } from "./process-strips";

const views = ["processes", "archetypes", "map", "motifs", "flow", "gaps"] as const;
type View = (typeof views)[number];

const motifLengths = ["2", "3", "4"] as const;
const gridKinds: GridKind[] = ["representations", "transformations"];

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded border border-line-strong p-0.5" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={option === value ? "h-6 rounded-sm bg-ink px-2.5 text-white capitalize" : "h-6 rounded-sm px-2.5 text-muted capitalize hover:text-ink"}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function Picker({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2 text-muted">
      {label}
      <Select value={value} onChange={(event) => onChange(event.target.value)} className="h-7 text-xs text-ink">
        {children}
      </Select>
    </label>
  );
}

const detailLabels: Record<FlowLevel, string> = { type: "role medium", role: "role", medium: "medium" };

export function CompareView({ records, map }: { records: SystemRecord[]; map?: EmbeddingMap }) {
  const entries = useEntries(records);
  const { query, setQuery, params, update } = useSystemQuery();
  const facets = useMemo(() => buildFacets(entries), [entries]);
  const visible = useMemo(() => filterEntries(entries, query), [entries, query]);

  const view: View = views.find((option) => option === params.get("view")) ?? "processes";
  const selected = params.get("sel") ?? undefined;
  const sort = stripSorts.find((option) => option === params.get("sort")) ?? "run";
  const length = motifLengths.find((option) => option === params.get("len")) ?? "3";
  const tools = params.get("tools") === "show";
  const level: FlowLevel = flowLevels.find((option) => option === params.get("level")) ?? "role";
  const regions = params.get("regions") !== "hide";

  const set = (key: string, value: string | undefined) =>
    update((next) => (value === undefined ? next.delete(key) : next.set(key, value)));
  const reset = (key: string, value: string | undefined) =>
    update((next) => {
      next.delete("sel");
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    });
  const select = (value: string | undefined) => set("sel", value);

  const strips = useMemo(() => (view === "processes" ? systemStrips(visible, sort) : []), [view, visible, sort]);
  const motifList = useMemo(
    () => (view === "motifs" ? motifs(visible, Number(length), tools).filter((motif) => motif.systems > 1).slice(0, motifLimit) : []),
    [view, visible, length, tools],
  );
  const flowData = useMemo(() => (view === "flow" ? flow(visible, level) : undefined), [view, visible, level]);
  const summary = useMemo(() => (view === "archetypes" ? archetypeSummary(visible) : undefined), [view, visible]);
  const placed = useMemo(() => (map ? placeProcesses(entries, map) : []), [entries, map]);
  const visibleIds = useMemo(() => new Set(visible.map((entry) => entry.id)), [visible]);
  const pointKeys = useMemo(() => map?.points.map((point) => point.key) ?? [], [map]);
  const similar = useSimilarSearch(pointKeys);
  const [focus, setFocus] = useState<ArchetypeKey>();
  const grids = useMemo(() => (view === "gaps" ? gridKinds.map((kind) => ({ kind, grid: grid(visible, kind) })) : []), [view, visible]);

  const figure = (size?: FigureSize) => {
    if (view === "flow" && flowData) return <FlowDiagram flow={flowData} selectedKey={selected} onSelect={select} size={size} />;
    return <EmptyState title="No processes match the filters" />;
  };

  const content = () => {
    if (visible.length === 0) return <EmptyState title="No systems match the filters" />;
    if (view === "archetypes" && summary) return <ArchetypeList summary={summary} selectedKey={selected} onSelect={select} />;
    if (view === "map") {
      if (!map) return <EmptyState title="No embedding map yet">Run npm run corpus:embed to build it.</EmptyState>;
      return (
        <MapView
          points={placed}
          visible={visibleIds}
          selectedId={Number(selected) || undefined}
          search={similar.state}
          focus={focus}
          regions={regions}
          missing={parsedProcesses(entries).length - placed.length}
          onSelect={(id) => {
            similar.clear();
            select(id === undefined ? undefined : String(id));
          }}
        />
      );
    }
    if (view === "processes") return <ProcessStrips rows={strips} selectedId={Number(selected) || undefined} onSelect={(id) => select(id === undefined ? undefined : String(id))} />;
    if (view === "motifs") return <MotifList motifs={motifList} selectedKey={selected} onSelect={select} />;
    if (view === "gaps")
      return (
        <div className="space-y-8 py-2">
          {grids.map(({ kind, grid: data }) => (
            <GapMatrix key={kind} kind={kind} grid={data} selectedKey={selected} onSelect={select} />
          ))}
        </div>
      );
    return figure();
  };

  const panel = () => {
    if (view === "archetypes" && summary)
      return <ArchetypePanel group={summary.groups.find((group) => group.key === selected)} total={summary.total} entries={visible} />;
    if (view === "map" && map)
      return <MapPanel points={placed} selected={entries.find((entry) => String(entry.id) === selected)} search={similar.state} agreement={map.agreement} />;
    if (view === "processes") return <StripPanel row={strips.find((row) => String(row.entry.id) === selected)} entries={visible} />;
    if (view === "motifs") return <MotifPanel motif={motifList.find((motif) => motif.key === selected)} entries={visible} />;
    if (view === "flow" && flowData) return <FlowPanel flow={flowData} selectedKey={selected} entries={visible} onSelect={select} />;
    if (view === "gaps") {
      const match = grids.flatMap(({ kind, grid: data }) =>
        data.rows.flatMap((row) => data.columns.flatMap((column) => (gridCellKey(kind, row, column) === selected ? [{ row, column, cell: data.cells.get(cellKey(row, column)) }] : []))),
      )[0];
      return <GapPanel cell={match?.cell} label={match && `${match.row} ${match.column}`} entries={visible} />;
    }
    return null;
  };

  const plot = useRef<HTMLDivElement>(null);
  const screenSize = () => {
    const svg = plot.current?.querySelector("svg");
    return svg ? { width: Number(svg.getAttribute("width")), height: Number(svg.getAttribute("height")) } : undefined;
  };
  const filename = ["compare", view, ...(view === "flow" ? [level] : [])].join("-");

  return (
    <>
      <FilterBar facets={facets} query={query} onChange={setQuery} resultCount={visible.length} total={entries.length} />

      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <Segmented label="View" options={views} value={view} onChange={(value) => reset("view", value === "processes" ? undefined : value)} />
        {view === "processes" && (
          <Picker label="Sort by" value={sort} onChange={(value) => set("sort", value === "run" ? undefined : value)}>
            {stripSorts.map((option) => (
              <option key={option} value={option}>
                {stripSortLabels[option]}
              </option>
            ))}
          </Picker>
        )}
        {view === "map" && map && (
          <>
            <MapSearch
              state={similar.state}
              onSearch={(query) => {
                select(undefined);
                similar.search(query);
              }}
              onClear={similar.clear}
            />
            <span className="inline-flex items-center gap-2 text-muted">
              Regions
              <Segmented label="Regions" options={["show", "hide"] as const} value={regions ? "show" : "hide"} onChange={(value) => set("regions", value === "hide" ? "hide" : undefined)} />
            </span>
            <ArchetypeLegend active={focus} onHover={setFocus} />
          </>
        )}
        {view === "archetypes" && <ArchetypeListLegend />}
        {view === "motifs" && (
          <>
            <Picker label="Length" value={length} onChange={(value) => reset("len", value === "3" ? undefined : value)}>
              {motifLengths.map((option) => (
                <option key={option} value={option}>
                  {option} steps
                </option>
              ))}
            </Picker>
            <span className="inline-flex items-center gap-2 text-muted">
              Tools
              <Segmented label="Tools" options={["hide", "show"] as const} value={tools ? "show" : "hide"} onChange={(value) => reset("tools", value === "show" ? "show" : undefined)} />
            </span>
          </>
        )}
        {view === "flow" && (
          <Picker label="Detail" value={level} onChange={(value) => reset("level", value === "role" ? undefined : value)}>
            {flowLevels.map((option) => (
              <option key={option} value={option}>
                {detailLabels[option]}
              </option>
            ))}
          </Picker>
        )}
        {(view === "processes" || view === "motifs") && <ActorLegend generative={view === "processes"} />}
        {view === "gaps" && <GapLegend />}
        {view === "flow" && (
          <div className="ml-auto">
            <ExportMenu renderFigure={figure} screenSize={screenSize} filename={filename} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-[1fr_17rem] gap-8">
        <div ref={plot} className="min-w-0 border-y border-line py-2">
          {content()}
        </div>
        <aside className="sticky top-4 max-h-[calc(100vh-2rem)] self-start overflow-y-auto pt-2">{panel()}</aside>
      </div>
    </>
  );
}
