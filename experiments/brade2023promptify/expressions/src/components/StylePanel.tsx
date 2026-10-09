// P5 (style → retrieve community examples → styled prompts) and P6 (human select styled prompt).
import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useAsync } from '../useAsync';
import { Spinner } from './Spinner';

export function StylePanel({ communityStatus }: { communityStatus: string }) {
  const { atomicStyle, subjectPrompt, retrievedExamples, styledPrompts, imagePrompt, set, setImagePrompt } = useStore();
  const [phase, setPhase] = useState<'retrieving' | 'writing' | null>(null);
  const [showExamples, setShowExamples] = useState(false);

  const run = useAsync(async () => {
    try {
      setPhase('retrieving'); // model_2 translate → tool_2 match
      const { retrievedExamples } = await api.retrieveStyle(atomicStyle);
      set({ retrievedExamples });
      setPhase('writing'); // tool_1 compose → model_1 expand~
      const { styledPrompts } = await api.expandStyle({
        subjectPrompt, atomicStyle, retrievedExamples: retrievedExamples.map((r) => r.prompt),
      });
      set({ styledPrompts });
      setImagePrompt(styledPrompts[0], 'styled', `style: ${atomicStyle}`); // tool_1 select default
    } finally {
      setPhase(null);
    }
  });

  const ready = communityStatus === 'ready';
  return (
    <section className="panel">
      <h2><span className="step">2</span> Style</h2>
      {!subjectPrompt && <p className="hint">Choose a subject first.</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (atomicStyle.trim() && subjectPrompt) void run.run(); }}>
        <input
          value={atomicStyle}
          placeholder="A style, e.g. “watercolor”"
          onChange={(e) => set({ atomicStyle: e.target.value })}
          aria-label="Atomic style"
        />
        <button disabled={!atomicStyle.trim() || !subjectPrompt || run.loading || !ready}>
          {run.loading ? <Spinner /> : styledPrompts.length ? 'Regenerate' : 'Apply'}
        </button>
      </form>
      {!ready && <p className="hint">{communityStatus === 'error' ? 'Community prompts failed to load.' : <Spinner label="Indexing community prompts…" />}</p>}
      {phase && <p className="hint"><Spinner label={phase === 'retrieving' ? 'Finding community prompts in this style…' : 'Writing styled prompts…'} /></p>}
      {run.error && <p className="error">{run.error}</p>}

      {retrievedExamples.length > 0 && (
        <details open={showExamples} onToggle={(e) => setShowExamples((e.target as HTMLDetailsElement).open)}>
          <summary>{retrievedExamples.length} community examples used</summary>
          <ul className="examples">
            {retrievedExamples.map((r) => (
              <li key={r.prompt}><span className="score">{r.score.toFixed(2)}</span> {r.prompt}</li>
            ))}
          </ul>
        </details>
      )}

      {styledPrompts.length > 0 && (
        <ul className="choices" aria-label="Styled prompts">
          {styledPrompts.map((p) => (
            <li key={p}>
              <button className={`choice ${p === imagePrompt ? 'selected' : ''}`} onClick={() => setImagePrompt(p, 'selected')}>
                {p}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
