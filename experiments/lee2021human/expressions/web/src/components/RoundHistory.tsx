// Each loop through process 4 adds a round; earlier rounds stay visible for comparison.
import { DIMENSIONS, DIMENSION_LABELS, FEATURE_INFO, Round } from "../api.ts";

function describe(r: Round) {
  const fb = r.feedback;
  if (!fb) return r.index === 0 ? "Initial assessment" : "Re-scored";
  const what =
    fb.action === "disable"
      ? "not relevant"
      : fb.action === "enable"
        ? "relevant again"
        : fb.action === "set_weight"
          ? `weight ${fb.weight}`
          : `impaired if ${fb.operator} ${fb.threshold}${fb.relative ? " × unaffected" : ""}`;
  return `${FEATURE_INFO[fb.feature].label} → ${DIMENSION_LABELS[fb.dimension]}: ${what}`;
}

export default function RoundHistory({ rounds }: { rounds: Round[] }) {
  return (
    <table className="data rounds">
      <thead>
        <tr>
          <th>#</th>
          <th>rules</th>
          <th>feedback</th>
          {DIMENSIONS.map((d) => (
            <th key={d}>{DIMENSION_LABELS[d]}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...rounds].reverse().map((r) => {
          const prev = rounds[r.index - 1];
          return (
            <tr key={r.index}>
              <td>{r.index}</td>
              <td>v{r.rulesVersion}</td>
              <td className="small">{describe(r)}</td>
              {DIMENSIONS.map((d) => {
                const changed = prev && prev.quality_predictions[d].label !== r.quality_predictions[d].label;
                return (
                  <td key={d} className={`${r.quality_predictions[d].label} ${changed ? "changed" : ""}`}>
                    {r.hybrid_scores[d].toFixed(2)} {r.quality_predictions[d].label === "normal" ? "N" : "I"}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
