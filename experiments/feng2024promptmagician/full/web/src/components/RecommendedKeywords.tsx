import type { RecommendedKeyword } from "../../../shared/types";

/** recommended_keywords_1 + keyword_importance_1 list; click = inspect (process 5), + = add to prompt. */
export function RecommendedKeywords({ keywords, inspected, matchCount, onInspect, onAdd }: {
  keywords: RecommendedKeyword[]; inspected: string | null; matchCount: number; onInspect: (k: string) => void; onAdd: (k: string) => void;
}) {
  if (!keywords.length) return null;
  return (
    <div className="reco">
      <span className="reco-title">Recommended keywords</span>
      {keywords.slice(0, 30).map((k) => (
        <span key={k.keyword} className={`chip ${inspected === k.keyword ? "active" : ""}`} style={{ opacity: 0.55 + 0.45 * k.importance }}>
          <button className="link" onClick={() => onInspect(k.keyword)} title="Highlight images whose prompt contains this keyword">
            {k.keyword}
          </button>
          <button className="link add" onClick={() => onAdd(k.keyword)} title="Add to prompt">+</button>
        </span>
      ))}
      {inspected && <span className="muted"> · “{inspected}” in {matchCount} prompts</span>}
    </div>
  );
}
