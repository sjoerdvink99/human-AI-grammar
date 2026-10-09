// creative_scores — a shared low–high creativity range; each generation spreads n scores across it.
import { creativeScores } from "../../../shared/types.ts";
import { useApp } from "../App.tsx";

export function useCreativeScores() {
  const { state } = useApp();
  return (n: number) => creativeScores(state.creativity.low, state.creativity.high, n);
}

export function CreativityControl({ n, compact }: { n: number; compact?: boolean }) {
  const { state, dispatch } = useApp();
  const { low, high } = state.creativity;
  const scores = creativeScores(low, high, n);
  const set = (l: number, h: number) => dispatch({ type: "setCreativity", low: Math.min(l, h), high: Math.max(l, h) });
  return (
    <div className={`creativity ${compact ? "compact" : ""}`}>
      <div className="creativity-head">
        <span>Creativity range</span>
        <span className="muted">
          {low.toFixed(2)} – {high.toFixed(2)}
        </span>
      </div>
      <div className="range-row">
        <label>
          low
          <input type="range" min={0} max={1} step={0.05} value={low} onChange={(e) => set(Number(e.target.value), high)} />
        </label>
        <label>
          high
          <input type="range" min={0} max={1} step={0.05} value={high} onChange={(e) => set(low, Number(e.target.value))} />
        </label>
      </div>
      <div className="score-bars" title={`${n} creative scores: ${scores.join(", ")}`}>
        {scores.map((s, i) => (
          <div key={i} className="score-bar">
            <div style={{ height: `${Math.max(6, s * 100)}%` }} />
          </div>
        ))}
      </div>
      {!compact && <div className="muted small">conventional ← → unexpected · one score per generated idea</div>}
    </div>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  return (
    <span className="score-badge" title={`creative score ${score.toFixed(2)}`}>
      <span className="score-fill" style={{ width: `${score * 100}%` }} />
      <span className="score-text">{score.toFixed(2)}</span>
    </span>
  );
}
