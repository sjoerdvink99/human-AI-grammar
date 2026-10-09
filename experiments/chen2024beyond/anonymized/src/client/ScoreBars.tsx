// r8 — evaluation numeric, shown as bars next to what it judges.
import type { InsightScores } from "../shared/types";

const METRICS = ["conciseness", "readability", "specificity", "novelty"] as const;

export function ScoreBars({ s, showKeyword }: { s: InsightScores; showKeyword?: boolean }) {
  return (
    <div className="scorebars">
      {METRICS.map((m) => (
        <div key={m} className="sb" title={`${m}: ${s[m].toFixed(2)}`}>
          <span className="sb-label">{m.slice(0, 5)}</span>
          <span className="sb-track"><span className="sb-fill" style={{ width: `${s[m] * 100}%` }} /></span>
        </div>
      ))}
      {showKeyword && <span className={s.keyword ? "kw yes" : "kw no"}>{s.keyword ? "✓ keyword" : "✗ keyword"}</span>}
      <span className="sb-total">{s.total.toFixed(2)}</span>
    </div>
  );
}
