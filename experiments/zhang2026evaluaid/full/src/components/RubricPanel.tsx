import type { AppState } from '../../shared/types';
import { criterionColor } from '../api';

interface Props {
  state: AppState;
  essayId: string | null;
  activeConsiderationId: string | null;
  onSelectConsideration: (id: string | null) => void;
  rubricSnippets: string[];
  onToggleRubricSnippet: (text: string) => void;
}

/**
 * Rubric panel. process 2: [human select] → active_consideration_1.
 * process 6: [human select] rubric descriptors → rubric_snippets_1*.
 */
export default function RubricPanel({ state, essayId, activeConsiderationId, onSelectConsideration, rubricSnippets, onToggleRubricSnippet }: Props) {
  if (!state.rubric) return null;
  const count = (qid: string) => state.evidenceSpans.filter((s) => s.essayId === essayId && s.considerationId === qid).length;
  return (
    <div className="rubric-panel">
      <h3>{state.rubric.title}</h3>
      {state.rubric.criteria.map((c) => {
        const color = criterionColor(state, c.id);
        const critSnippet = `${c.name}: ${c.description}`;
        return (
          <div key={c.id} className="criterion" style={{ borderLeftColor: color }}>
            <div className="crit-head">
              <strong style={{ color }}>{c.name}</strong> <span className="muted small">/ {c.maxPoints}</span>
            </div>
            <label className="descriptor">
              <input type="checkbox" checked={rubricSnippets.includes(critSnippet)} onChange={() => onToggleRubricSnippet(critSnippet)} title="Use in feedback" />
              <span className="small">{c.description}</span>
            </label>
            <div className="questions">
              {state.considerations
                .filter((q) => q.criterionId === c.id)
                .map((q) => (
                  <button
                    key={q.id}
                    className={'question' + (q.id === activeConsiderationId ? ' active' : '')}
                    style={{ '--c': color } as React.CSSProperties}
                    onClick={() => onSelectConsideration(q.id === activeConsiderationId ? null : q.id)}
                  >
                    <span className="qid">{q.id}</span> {q.question}
                    <span className={'count' + (count(q.id) === 0 ? ' zero' : '')}>{count(q.id)}</span>
                  </button>
                ))}
            </div>
            {c.levels.length > 0 && (
              <details className="levels">
                <summary className="small muted">Level descriptors (tick to use in feedback)</summary>
                {c.levels.map((l) => {
                  const snip = `${c.name} — ${l.label} (${l.points}): ${l.descriptor}`;
                  return (
                    <label key={l.id} className="descriptor">
                      <input type="checkbox" checked={rubricSnippets.includes(snip)} onChange={() => onToggleRubricSnippet(snip)} />
                      <span className="small">
                        <strong>{l.points} {l.label}</strong> — {l.descriptor}
                      </span>
                    </label>
                  );
                })}
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
