// r5 (+ r6) shown as a table: the filtered rows r14, with search matches r16 highlighted.
import type { Assessment, Prediction } from "../../shared/types";
import { AGREEMENT_COLORS, labelColor } from "../colors";

export function ResultsTable({
  predictions,
  assessments,
  labelOrder,
  matches,
}: {
  predictions: Prediction[];
  assessments: Assessment[];
  labelOrder: string[];
  matches: Set<string> | null;
}) {
  const assessmentOf = new Map(assessments.map((a) => [a.id, a]));
  const rows = matches ? [...predictions].sort((a, b) => Number(matches.has(b.id)) - Number(matches.has(a.id))) : predictions;
  return (
    <section className="panel">
      <h3>
        Predictions <span className="rid">r5 + r6</span>
      </h3>
      <div className="tablewrap">
        <table className="results">
          <thead>
            <tr>
              <th>id</th>
              <th>text</th>
              <th>label</th>
              <th>conf.</th>
              <th>reference</th>
              <th>agreement</th>
              <th>rationale</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const a = assessmentOf.get(p.id);
              return (
                <tr key={p.id} className={matches ? (matches.has(p.id) ? "match" : "dim") : ""}>
                  <td className="muted">{p.id}</td>
                  <td>{p.text}</td>
                  <td>
                    <span className="badge" style={{ background: labelColor(p.label, labelOrder) }}>
                      {p.label}
                    </span>
                  </td>
                  <td>
                    {p.confidence.toFixed(2)} <span className={`band ${a?.confidenceBand}`}>{a?.confidenceBand}</span>
                  </td>
                  <td>{p.gold}</td>
                  <td>
                    {a && (
                      <span className="badge" style={{ background: AGREEMENT_COLORS[a.agreement] }}>
                        {a.agreement}
                      </span>
                    )}
                  </td>
                  <td className="muted">{p.error ?? p.rationale}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
