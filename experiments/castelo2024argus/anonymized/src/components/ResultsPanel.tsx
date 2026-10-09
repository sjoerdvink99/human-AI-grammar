// Process 3: human select r11 (facet) → tool select r12* → human select r13.
import type { FacetSelection, SearchResult } from "../../shared/types.ts";
import { facetCounts, filterByFacet } from "../lib/tools.ts";

const FACETS: FacetSelection["facet"][] = ["collection", "variable", "district", "publisher", "tag"];

export function ResultsPanel({
  results,
  facet,
  onFacet,
  selectedId,
  onOpen,
}: {
  results: SearchResult[]; // r10*
  facet: FacetSelection | null; // r11
  onFacet: (f: FacetSelection | null) => void;
  selectedId: string | null;
  onOpen: (r: SearchResult) => void;
}) {
  const filtered = filterByFacet(results, facet); // r12*
  if (!results.length) return <div className="empty">No datasets matched this query. Try another collection.</div>;
  return (
    <div className="results">
      <aside className="facets">
        {FACETS.map((f) => (
          <div key={f} className="facet">
            <div className="field-label">{f}</div>
            {facetCounts(results, f)
              .slice(0, 8)
              .map(([v, n]) => {
                const on = facet?.facet === f && facet.value === v;
                return (
                  <button key={v} className={`chip ${on ? "on" : ""}`} onClick={() => onFacet(on ? null : { facet: f, value: v })}>
                    {v} <small>{n}</small>
                  </button>
                );
              })}
          </div>
        ))}
      </aside>
      <div className="result-list">
        <div className="result-head">
          {filtered.length} of {results.length} datasets
          {facet && (
            <button className="chip on" onClick={() => onFacet(null)}>
              {facet.facet}: {facet.value} ✕
            </button>
          )}
        </div>
        {filtered.map((r) => (
          <article key={r.id} className={`result ${r.id === selectedId ? "selected" : ""}`}>
            <header>
              <h4>{r.title}</h4>
              <span className="score" title="relevance score">
                {r.score}
              </span>
            </header>
            <p>{r.description}</p>
            <div className="meta">
              <span>{r.collection}</span>
              <span>{r.publisher}</span>
              <span>
                {r.start.slice(0, 4)}–{r.end.slice(0, 4)}
              </span>
              <span>{r.stations.length} stations</span>
              <span>updated {r.lastUpdated}</span>
            </div>
            {r.reasons.length > 0 && <div className="reasons">Why: {r.reasons.join(" · ")}</div>}
            <button className="primary small" onClick={() => onOpen(r)}>
              {r.id === selectedId ? "Opened" : "Open dataset"}
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
