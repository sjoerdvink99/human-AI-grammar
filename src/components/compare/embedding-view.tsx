"use client";

import { LoaderCircle, Search, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProcessMap } from "@/components/map/process-map";
import type { SearchState } from "@/components/map/use-similar-search";
import type { PlacedProcess } from "@/domain/systems/embedding";
import type { SystemEntry } from "@/domain/systems/types";
import { formatScore, processAnchor } from "@/lib/format";
import { PanelHeading } from "./process-list";

const mapHeight = 620;

export function MapSearch({ state, onSearch, onClear }: { state: SearchState; onSearch: (query: string) => void; onClear: () => void }) {
  const [text, setText] = useState("");
  return (
    <form
      role="search"
      className="inline-flex h-7 items-center gap-1.5 rounded border border-line-strong px-2 focus-within:border-ink"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text);
      }}
    >
      {state.status === "loading" ? <LoaderCircle className="size-3.5 animate-spin text-faint" /> : <Search className="size-3.5 text-faint" />}
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Find processes like…"
        aria-label="Find similar processes"
        className="w-56 bg-transparent text-xs text-ink outline-none placeholder:text-faint"
      />
      {state.status !== "idle" && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            onClear();
          }}
          className="text-faint hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      )}
    </form>
  );
}

export function EmbeddingMap({
  points,
  visible,
  selectedId,
  search,
  missing,
  onSelect,
}: {
  points: PlacedProcess[];
  visible: ReadonlySet<number>;
  selectedId?: number;
  search: SearchState;
  missing: number;
  onSelect: (id: number | undefined) => void;
}) {
  const highlighted = new Set([
    ...points.filter((point) => point.entry.id === selectedId).map((point) => point.key),
    ...(search.status === "done" ? search.matches.map((match) => match.key) : []),
  ]);
  return (
    <>
      <ProcessMap
        points={points}
        isActive={(point) => visible.has(point.entry.id)}
        highlighted={highlighted}
        height={mapHeight}
        label="Processes placed by the meaning of their descriptions"
        onSelect={(point) => onSelect(point?.entry.id)}
      />
      {missing > 0 && (
        <p className="px-2 pt-2 text-xs text-faint">
          {missing} processes are not on the map yet. Run npm run corpus:export and then npm run corpus:embed to place them.
        </p>
      )}
    </>
  );
}

function ProcessLink({ point }: { point: PlacedProcess }) {
  return (
    <Link href={`/systems/${point.entry.id}#${processAnchor(point.order)}`} className="block text-ink hover:text-accent">
      {point.name}
    </Link>
  );
}

export function MapPanel({
  points,
  selected,
  search,
}: {
  points: PlacedProcess[];
  selected?: SystemEntry;
  search: SearchState;
}) {
  const byKey = new Map(points.map((point) => [point.key, point]));

  if (search.status === "loading") {
    return (
      <div className="space-y-2 text-xs text-muted">
        <PanelHeading title="Searching" detail={`“${search.query}”`} />
        <p>The sentence model loads once (about 23 MB) and then runs in your browser.</p>
      </div>
    );
  }

  if (search.status === "error") {
    return (
      <div className="space-y-2 text-xs text-muted">
        <PanelHeading title="Search failed" detail={`“${search.query}”`} />
        <p className="text-danger">{search.message}</p>
      </div>
    );
  }

  if (search.status === "done") {
    return (
      <div>
        <PanelHeading title="Closest processes" detail={`“${search.query}”`} />
        <ol className="space-y-2.5 text-xs">
          {search.matches.flatMap((match) => {
            const point = byKey.get(match.key);
            if (!point) return [];
            return (
              <li key={match.key}>
                <div className="flex items-baseline gap-2">
                  <ProcessLink point={point} />
                  <span className="ml-auto text-faint tabular-nums">{formatScore(match.score)}</span>
                </div>
                <p className="text-muted">{point.entry.name}</p>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  if (selected) {
    const own = points.filter((point) => point.entry.id === selected.id);
    return (
      <div>
        <PanelHeading title={<Link href={`/systems/${selected.id}`} className="hover:text-accent">{selected.name}</Link>} detail={`${selected.paper.venue} ${selected.paper.year}`} />
        <ul className="mt-3 space-y-2 border-t border-line pt-4 text-xs">
          {own.map((point) => (
            <li key={point.key}>
              <ProcessLink point={point} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-2 text-xs text-muted">
      <PanelHeading title="Map" />
      <p>Each dot is a process, placed by what its description is about. Processes on similar tasks sit close together, whichever system they come from.</p>
      <p>Select a dot to see its system, or describe a process to find the closest ones.</p>
    </div>
  );
}
