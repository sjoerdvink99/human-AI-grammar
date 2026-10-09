// P1 (expand subject), P2 (steer suggestions, loop), P3 (human select suggestion).
import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useAsync } from '../useAsync';
import { Spinner } from './Spinner';

export function SubjectPanel() {
  const { atomicSubject, subjectSuggestions, subjectHistory, subjectPrompt, set, addSubjectRound } = useStore();
  const [steeringInstruction, setSteering] = useState('');
  const [viewRound, setViewRound] = useState<number | null>(null);

  // P1: atomic_subject → tool_1 compose → model_1 expand~ → tool_1 compose (history) → tool_1 select
  const expand = useAsync(async () => {
    const { subjectQuery, subjectSuggestions } = await api.expandSubject(atomicSubject);
    addSubjectRound({ kind: 'expand', atomicSubject, query: subjectQuery, suggestions: subjectSuggestions, at: Date.now() });
    setViewRound(null);
  });

  // P2: + steering_instruction → tool_1 compose → model_1 modify~ → history → select (loops back)
  const steer = useAsync(async () => {
    const { steeredSubjectQuery, subjectSuggestions: next } = await api.steerSubject({
      atomicSubject, subjectPrompt, subjectSuggestions, steeringInstruction,
    });
    addSubjectRound({
      kind: 'steer', atomicSubject, steering: steeringInstruction,
      query: JSON.stringify(steeredSubjectQuery), suggestions: next, at: Date.now(),
    });
    setSteering('');
    setViewRound(null);
  });

  const rounds = subjectHistory.rounds;
  const shownRound = viewRound !== null ? rounds[viewRound] : null;
  const shown = shownRound ? shownRound.suggestions : subjectSuggestions;
  const busy = expand.loading || steer.loading;

  return (
    <section className="panel">
      <h2><span className="step">1</span> Subject</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (atomicSubject.trim()) void expand.run(); }}>
        <input
          value={atomicSubject}
          placeholder="A short subject, e.g. “a fox”"
          onChange={(e) => set({ atomicSubject: e.target.value })}
          aria-label="Atomic subject"
        />
        <button disabled={!atomicSubject.trim() || busy}>{expand.loading ? <Spinner /> : subjectSuggestions.length ? 'Regenerate' : 'Suggest'}</button>
      </form>
      {expand.error && <p className="error">{expand.error}</p>}

      {rounds.length > 1 && (
        <div className="rounds" aria-label="Suggestion history">
          {rounds.map((r, i) => (
            <button
              key={r.at}
              className={`chip small ${(viewRound ?? rounds.length - 1) === i ? 'active' : ''}`}
              title={r.steering ? `Steered: ${r.steering}` : `Expanded “${r.atomicSubject}”`}
              onClick={() => setViewRound(i === rounds.length - 1 ? null : i)}
            >
              {i + 1}{r.kind === 'steer' ? ` · ${r.steering?.slice(0, 14)}` : ''}
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 && (
        <ul className="choices" aria-label="Subject suggestions">
          {shown.map((s) => (
            <li key={s}>
              <button className={`choice ${s === subjectPrompt ? 'selected' : ''}`} onClick={() => set({ subjectPrompt: s })}>
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}

      {subjectSuggestions.length > 0 && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (steeringInstruction.trim()) void steer.run(); }}>
          <input
            value={steeringInstruction}
            placeholder="Steer the suggestions, e.g. “more whimsical”"
            onChange={(e) => setSteering(e.target.value)}
            aria-label="Steering instruction"
          />
          <button disabled={!steeringInstruction.trim() || !subjectPrompt || busy}>{steer.loading ? <Spinner /> : 'Steer'}</button>
        </form>
      )}
      {steer.error && <p className="error">{steer.error}</p>}
    </section>
  );
}
