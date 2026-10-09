// data_summary_1 / data_summary_2
import type { DataSummary } from "../../../shared/types";

const fmt = (v: unknown) => (typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v ?? ""));

export function SummaryPanel({ summary, onPick, enriching }: { summary: DataSummary; onPick: (p: string) => void; enriching: boolean }) {
  return (
    <div className="summary">
      <div className="muted small">
        {summary.rowCount} rows · {summary.columns.length} columns · {summary.expanded ? "data_summary_2 (enriched)" : enriching ? "enriching…" : "data_summary_1"}
      </div>
      {summary.description && <p>{summary.description}</p>}
      <ul className="columns">
        {summary.columns.map((c) => (
          <li key={c.name}>
            <div>
              <strong>{c.name}</strong> <span className={`type type-${c.type}`}>{c.type}</span>
              {c.semanticType && <span className="badge">{c.semanticType}</span>}
            </div>
            {c.description && <div className="small">{c.description}</div>}
            <div className="muted small">
              {c.type === "quantitative" || c.type === "temporal"
                ? `${fmt(c.min)} – ${fmt(c.max)}${c.mean !== undefined ? ` · mean ${fmt(c.mean)}` : ""}`
                : `${c.unique} values: ${c.samples.slice(0, 4).map(String).join(", ")}${c.unique > 4 ? "…" : ""}`}
              {c.missing > 0 && ` · ${c.missing} missing`}
            </div>
          </li>
        ))}
      </ul>
      {summary.suggestedPrompts && summary.suggestedPrompts.length > 0 && (
        <div>
          <div className="muted small">Try:</div>
          {summary.suggestedPrompts.map((p) => (
            <button key={p} className="chip" onClick={() => onPick(p)}>{p}</button>
          ))}
        </div>
      )}
    </div>
  );
}
