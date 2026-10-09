// quality_predictions shown next to the scores they come from (hybrid = α·ML + (1−α)·rules).
import { DIMENSIONS, DIMENSION_LABELS, DimensionScores, Round, TherapistAssessment } from "../api.ts";

export default function PredictionPanel({
  round,
  previous,
  ml,
  alpha,
  therapist,
  rationale,
}: {
  round: Round;
  previous: Round | null;
  ml: DimensionScores;
  alpha: number;
  therapist: TherapistAssessment | null;
  rationale: string;
}) {
  return (
    <div className="preds">
      {DIMENSIONS.map((d) => {
        const p = round.quality_predictions[d];
        const h = round.hybrid_scores[d];
        const r = round.rule_scores.scores[d];
        const delta = previous ? h - previous.hybrid_scores[d] : 0;
        const changed = previous && previous.quality_predictions[d].label !== p.label;
        const t = therapist?.labels[d];
        return (
          <div key={d} className="pred">
            <div className="row space">
              <b>{DIMENSION_LABELS[d]}</b>
              <span>
                {changed && <span className="pill warn">changed</span>}
                <span className={`chip ${p.label}`}>{p.label}</span>
              </span>
            </div>
            <div className="scorebar" title="P(normal): 0 = impaired, 1 = normal">
              <div className="threshold" />
              <div className={`fill ${p.label}`} style={{ width: `${h * 100}%` }} />
              <div className="marker ml" style={{ left: `${ml[d] * 100}%` }} title={`ML ${ml[d].toFixed(2)}`}>
                ◆
              </div>
              {r !== null && (
                <div className="marker rule" style={{ left: `${r * 100}%` }} title={`Rules ${r.toFixed(2)}`}>
                  ▲
                </div>
              )}
            </div>
            <div className="small muted row space">
              <span>
                hybrid {h.toFixed(2)}
                {previous && Math.abs(delta) > 0.0005 && (
                  <span className={delta > 0 ? "up" : "down"}>
                    {" "}
                    ({delta > 0 ? "+" : ""}
                    {delta.toFixed(2)})
                  </span>
                )}{" "}
                · ◆ ML {ml[d].toFixed(2)} · ▲ rules {r === null ? "none active" : r.toFixed(2)}
              </span>
              <span>confidence {(p.confidence * 100).toFixed(0)}%</span>
            </div>
            {t && (
              <div className={`small ${t === p.label ? "agree" : "disagree"}`}>
                Therapist: {t} {t === p.label ? "✓ agrees" : "✕ disagrees"}
              </div>
            )}
          </div>
        );
      })}
      <p className="muted small">
        P(normal), threshold 0.5. Hybrid = {alpha}·ML + {(1 - alpha).toFixed(1)}·rules (ML only when a dimension has no active rule).
      </p>
      {rationale && (
        <details className="small">
          <summary>Model reasoning</summary>
          <p>{rationale}</p>
        </details>
      )}
    </div>
  );
}
