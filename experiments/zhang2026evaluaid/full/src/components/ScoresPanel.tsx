import type { AppState, Essay } from '../../shared/types';
import { api, criterionColor } from '../api';

interface Props {
  state: AppState;
  essay: Essay;
  run: (p: Promise<AppState>) => Promise<AppState | undefined>;
}

/** process 5: [human evaluate] current_essay_1 + rubric_1 → scores_1*. Scores are only ever set by the grader. */
export default function ScoresPanel({ state, essay, run }: Props) {
  if (!state.rubric) return null;
  const scores = state.scores[essay.id] ?? {};
  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  const max = state.rubric.criteria.reduce((a, c) => a + c.maxPoints, 0);
  return (
    <div className="scores">
      <p className="small muted">Your scores for {essay.title}. Evidence and comparisons are advisory; you decide.</p>
      {state.rubric.criteria.map((c) => {
        const v = scores[c.id];
        const options = Array.from({ length: c.maxPoints + 1 }, (_, i) => i);
        const level = c.levels.find((l) => l.points === v);
        return (
          <div key={c.id} className="score-row" style={{ borderLeftColor: criterionColor(state, c.id) }}>
            <div className="crit-head">
              <strong>{c.name}</strong>
              <span className="muted small">{v ?? '–'} / {c.maxPoints}</span>
            </div>
            <div className="seg">
              {options.map((o) => (
                <button
                  key={o}
                  className={v === o ? 'seg-btn active' : 'seg-btn'}
                  title={c.levels.find((l) => l.points === o)?.descriptor}
                  onClick={() => run(api.score(essay.id, c.id, v === o ? null : o))}
                >
                  {o}
                </button>
              ))}
            </div>
            {level && <div className="small muted">{level.label}: {level.descriptor}</div>}
          </div>
        );
      })}
      <div className="total">
        Total: <strong>{total}</strong> / {max}
        <span className="muted small"> · {Object.keys(scores).length}/{state.rubric.criteria.length} criteria scored</span>
      </div>
    </div>
  );
}
