// Process 4, [human specify]: (filters: instruction record)
import type { Filters } from "../types";
import { DEFAULT_FILTERS, isFiltering } from "../lib/filter";
import { clusterColor } from "../lib/views";

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  numClusters: number;
  templates: string[];
  values: string[];
  topK: number;
}

const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function FiltersPanel({ filters, onChange, numClusters, templates, values, topK }: Props) {
  const set = (p: Partial<Filters>) => onChange({ ...filters, ...p });
  return (
    <div className="filters">
      <label>
        Min. probability <b>{filters.minProbability.toFixed(2)}</b>
        <input type="range" min={0} max={0.5} step={0.01} value={filters.minProbability} onChange={(e) => set({ minProbability: +e.target.value })} />
      </label>
      <label>
        Max. rank <b>{Math.min(filters.maxRank, topK)}</b>
        <input type="range" min={1} max={topK} value={Math.min(filters.maxRank, topK)} onChange={(e) => set({ maxRank: +e.target.value === topK ? 25 : +e.target.value })} />
      </label>
      <label>Clusters</label>
      <div className="chips">
        {Array.from({ length: numClusters }, (_, c) => (
          <button key={c} className={`chip ${filters.clusters.includes(c) ? "active" : ""}`} style={{ borderColor: clusterColor(c) }} onClick={() => set({ clusters: toggleIn(filters.clusters, c) })}>
            <span className="swatch" style={{ background: clusterColor(c) }} /> {c + 1}
          </button>
        ))}
      </div>
      {values.length > 1 && (
        <>
          <label>Values</label>
          <div className="chips">
            {values.map((v) => (
              <button key={v} className={`chip ${filters.values.includes(v) ? "active" : ""}`} onClick={() => set({ values: toggleIn(filters.values, v) })}>
                {v || "(none)"}
              </button>
            ))}
          </div>
        </>
      )}
      {templates.length > 1 && (
        <>
          <label>Templates</label>
          <div className="chips">
            {templates.map((t, i) => (
              <button key={t} title={t} className={`chip ${filters.templates.includes(t) ? "active" : ""}`} onClick={() => set({ templates: toggleIn(filters.templates, t) })}>
                T{i + 1}
              </button>
            ))}
          </div>
        </>
      )}
      {isFiltering(filters) && (
        <button className="small" onClick={() => onChange(DEFAULT_FILTERS)}>
          Clear filters
        </button>
      )}
    </div>
  );
}
