// Process 2: human specify r7 → tool execute → r8 → human specify r9 → tool execute → r10*.
import { COLLECTIONS, RANKINGS, type Collection, type Query, type Ranking } from "../../shared/types.ts";

export function SearchPanel({
  collection,
  onCollection,
  query,
  ranking,
  onRanking,
  busy,
}: {
  collection: Collection | null; // r7
  onCollection: (c: Collection) => void;
  query: Query | null; // r8
  ranking: Ranking | null; // r9
  onRanking: (r: Ranking) => void;
  busy: boolean;
}) {
  return (
    <div className="search">
      <div className="control">
        <span className="field-label">1 · Search in collection</span>
        <div className="seg">
          {COLLECTIONS.map((c) => (
            <button key={c} className={c === collection ? "on" : ""} onClick={() => onCollection(c)} disabled={busy}>
              {c}
            </button>
          ))}
        </div>
      </div>
      {query && (
        <div className="query-record">
          <span className="field-label">Query (built from your labels)</span>
          <dl>
            <dt>collection</dt>
            <dd>{query.collection}</dd>
            <dt>topic</dt>
            <dd>{query.topic ?? "—"}</dd>
            <dt>variables</dt>
            <dd>{query.variables.join(", ") || "—"}</dd>
            <dt>places</dt>
            <dd>{query.places.join(", ") || "—"}</dd>
            <dt>years</dt>
            <dd>{query.years.join(", ") || "—"}</dd>
            <dt>keywords</dt>
            <dd>{query.keywords.join(", ") || "—"}</dd>
          </dl>
        </div>
      )}
      {query && (
        <div className="control">
          <span className="field-label">2 · Rank results by</span>
          <div className="seg">
            {RANKINGS.map((r) => (
              <button key={r} className={r === ranking ? "on" : ""} onClick={() => onRanking(r)} disabled={busy}>
                {r}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
