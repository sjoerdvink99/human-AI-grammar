import { useState } from "react";
import type { Dataset } from "../lib/types";
import { highlightTerms } from "../lib/keyword";

export interface TableItem {
  rowId: number;
  text: string;
  score?: number;
  extra?: Record<string, string>;
}

/** tool_1 translate: a language* collection -> table (r11, r16, r37, r43) */
export function ResultsTable({
  items,
  dataset,
  metaColumns,
  highlight,
  title,
  csvName,
}: {
  items: TableItem[];
  dataset: Dataset;
  metaColumns: string[];
  highlight?: string;
  title?: string;
  csvName?: string;
}) {
  const [limit, setLimit] = useState(50);
  const byId = new Map(dataset.rows.map((r) => [r.id, r]));
  const extraCols = [...new Set(items.flatMap((i) => Object.keys(i.extra ?? {})))];
  const hasScore = items.some((i) => i.score !== undefined);

  const download = () => {
    const head = ["row", ...(hasScore ? ["score"] : []), "text", ...metaColumns, ...extraCols];
    const esc = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const lines = items.map((i) =>
      [i.rowId, ...(hasScore ? [i.score?.toFixed(3)] : []), i.text, ...metaColumns.map((c) => byId.get(i.rowId)?.values[c]), ...extraCols.map((c) => i.extra?.[c])]
        .map(esc)
        .join(",")
    );
    const blob = new Blob([[head.map(esc).join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = csvName ?? "results.csv";
    a.click();
  };

  return (
    <div className="table-wrap">
      <div className="table-head">
        <strong>{title ?? "Results"}</strong>
        <span className="muted">{items.length} rows</span>
        {items.length > 0 && (
          <button className="link" onClick={download}>
            Download CSV
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="muted">No rows.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>row</th>
              {hasScore && <th>score</th>}
              <th>text</th>
              {metaColumns.map((c) => (
                <th key={c}>{c}</th>
              ))}
              {extraCols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.slice(0, limit).map((i) => (
              <tr key={i.rowId}>
                <td className="num">{i.rowId}</td>
                {hasScore && (
                  <td className="num">
                    <ScoreBar score={i.score ?? 0} />
                  </td>
                )}
                <td className="text">
                  <Highlighted text={i.text} query={highlight} />
                </td>
                {metaColumns.map((c) => (
                  <td key={c}>{byId.get(i.rowId)?.values[c]}</td>
                ))}
                {extraCols.map((c) => (
                  <td key={c}>{i.extra?.[c]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.length > limit && (
        <button className="link" onClick={() => setLimit(limit + 100)}>
          Show more ({items.length - limit} hidden)
        </button>
      )}
    </div>
  );
}

function ScoreBar({ score }: { score: number }) {
  const w = Math.max(0, Math.min(1, score)) * 50;
  return (
    <span className="scorebar" title={score.toFixed(3)}>
      <span style={{ width: w }} />
      {score.toFixed(2)}
    </span>
  );
}

function Highlighted({ text, query }: { text: string; query?: string }) {
  const terms = query ? highlightTerms(query).filter((t) => t.length > 0) : [];
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>))}
    </>
  );
}
