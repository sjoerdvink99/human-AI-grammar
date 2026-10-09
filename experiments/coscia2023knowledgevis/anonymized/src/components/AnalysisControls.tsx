// Process 4 [human specify] r13 (filter) and process 5 [human specify] r15 (search).
import { AGREEMENTS, type Filter } from "../../shared/types";
import { AGREEMENT_COLORS, labelColor } from "../colors";

export function FilterPanel({
  filter,
  setFilter,
  labelOrder,
  shown,
  total,
}: {
  filter: Filter;
  setFilter: (f: Filter) => void;
  labelOrder: string[];
  shown: number;
  total: number;
}) {
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="panel">
      <h3>
        Filter <span className="rid">r13</span>
        <span className="muted"> {shown} of {total} rows (r14)</span>
      </h3>
      <div className="row gap wrap">
        <span className="muted">Labels</span>
        {labelOrder.map((l) => (
          <button
            key={l}
            className={`chip ${filter.labels.includes(l) ? "on" : ""}`}
            style={filter.labels.includes(l) ? { background: labelColor(l, labelOrder), color: "white" } : {}}
            onClick={() => setFilter({ ...filter, labels: toggle(filter.labels, l) })}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="row gap wrap">
        <span className="muted">Agreement</span>
        {AGREEMENTS.map((a) => (
          <button
            key={a}
            className={`chip ${filter.agreements.includes(a) ? "on" : ""}`}
            style={filter.agreements.includes(a) ? { background: AGREEMENT_COLORS[a], color: "white" } : {}}
            onClick={() => setFilter({ ...filter, agreements: toggle(filter.agreements, a) })}
          >
            {a}
          </button>
        ))}
      </div>
      <div className="row gap">
        <span className="muted">Confidence</span>
        <input
          type="range" min={0} max={1} step={0.05} value={filter.minConfidence}
          onChange={(e) => setFilter({ ...filter, minConfidence: Math.min(Number(e.target.value), filter.maxConfidence) })}
        />
        <span>{filter.minConfidence.toFixed(2)}–{filter.maxConfidence.toFixed(2)}</span>
        <input
          type="range" min={0} max={1} step={0.05} value={filter.maxConfidence}
          onChange={(e) => setFilter({ ...filter, maxConfidence: Math.max(Number(e.target.value), filter.minConfidence) })}
        />
        <button className="link" onClick={() => setFilter({ labels: [], agreements: [], minConfidence: 0, maxConfidence: 1 })}>
          clear
        </button>
      </div>
    </div>
  );
}

export function SearchBox({ query, setQuery, matchCount }: { query: string; setQuery: (q: string) => void; matchCount: number | null }) {
  return (
    <div className="panel">
      <h3>
        Search <span className="rid">r15</span>
        {matchCount !== null && <span className="muted"> {matchCount} matching rows (r16)</span>}
      </h3>
      <div className="row gap">
        <input className="grow" placeholder="words in text, label or rationale…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {query && (
          <button className="link" onClick={() => setQuery("")}>
            clear
          </button>
        )}
      </div>
    </div>
  );
}
