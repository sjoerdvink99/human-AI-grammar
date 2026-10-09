// P3 (questions r14 → chosen question r15 → candidates r17 + evidence r16 → scores r18 → filtered r19)
// and P4 (human selects one of r19 → graph edit → analysis).
import { Status } from '../components/Status';
import { CANDIDATE_THRESHOLD } from '../../shared/tools';
import { runP3Candidates, runP3Questions, runP4 } from '../pipelines';
import { setState, useStore } from '../store';

export function DiscoverPanel() {
  const questions = useStore((s) => s.questions);
  const question = useStore((s) => s.question);
  const candidates = useStore((s) => s.candidates);
  const accepted = useStore((s) => s.accepted);
  const busy3 = useStore((s) => s.busy.p3);
  const busy4 = useStore((s) => s.busy.p4);
  const scored = candidates.some((c) => c.score !== undefined);
  const rejected = scored ? candidates.filter((c) => !accepted.includes(c)) : [];

  return (
    <div className="stack">
      <p className="muted small">
        Let the analyst model suggest what to look for next. Pick a question; it proposes new dimensions grounded in specific
        images, scores them, and keeps those scoring at least {CANDIDATE_THRESHOLD}.
      </p>
      <button className={questions.length ? '' : 'primary'} disabled={!!busy3} onClick={() => runP3Questions()}>
        {questions.length ? 'Suggest other questions' : 'Suggest questions'}
      </button>
      {questions.length > 0 && (
        <ul className="choices">
          {questions.map((q) => (
            <li key={q}>
              <button className={q === question ? 'choice on' : 'choice'} disabled={!!busy3} onClick={() => runP3Candidates(q)}>
                {q}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Status k="p3" />
      {question && candidates.length > 0 && (
        <div className="stack">
          <h3>Proposed dimensions</h3>
          {!scored && <p className="muted small">Evaluating…</p>}
          {accepted.map((c) => (
            <div
              key={c.name}
              className="candidate"
              onMouseEnter={() => setState({ hoverEvidence: c.evidenceImageIds })}
              onMouseLeave={() => setState({ hoverEvidence: [] })}
            >
              <div className="card-head">
                <strong>{c.name}</strong>
                <span className="score" title="Evaluation score (r18)">
                  <span className="score-bar" style={{ width: `${(c.score ?? 0) * 100}%` }} />
                  <span className="small">{(c.score ?? 0).toFixed(2)}</span>
                </span>
              </div>
              <div className="small">{c.description}</div>
              <div className="values">
                {c.values.map((v) => (
                  <span key={v} className="chip">
                    {v}
                  </span>
                ))}
              </div>
              <div className="muted small">{c.rationale}</div>
              <div className="muted small">Evidence (hover to highlight): {c.evidenceImageIds.join(', ') || '—'}</div>
              <button className="primary small" disabled={!!busy4} onClick={() => runP4(c)}>
                Add &amp; analyse
              </button>
            </div>
          ))}
          {scored && accepted.length === 0 && <p className="muted small">No proposal passed the evaluation. Try another question.</p>}
          {rejected.length > 0 && (
            <details>
              <summary className="muted small">{rejected.length} proposal(s) filtered out</summary>
              {rejected.map((c) => (
                <div key={c.name} className="muted small">
                  {c.name} — score {(c.score ?? 0).toFixed(2)}
                </div>
              ))}
            </details>
          )}
          <Status k="p4" />
        </div>
      )}
    </div>
  );
}
