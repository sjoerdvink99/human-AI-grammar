import { useState } from 'react';
import type { State } from '../store';
import type { Actions } from '../App';

interface Props {
  state: State;
  actions: Actions;
}

export function PromptPanel({ state, actions }: Props) {
  const { dispatch } = actions;
  const set = (patch: Partial<State>) => dispatch({ type: 'set', patch });
  const [editStart, setEditStart] = useState<string | null>(null);
  const [showExamples, setShowExamples] = useState(false);
  const s = state.generationSettings;

  return (
    <aside className="left">
      {/* Process 1 — Subject ideation */}
      <section>
        <h2>1 · Subject</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (state.atomicSubject.trim()) actions.extendSubject();
          }}
        >
          <input
            placeholder="Short subject, e.g. “a fox”"
            value={state.atomicSubject}
            onChange={(e) => set({ atomicSubject: e.target.value })}
          />
          <button disabled={!state.atomicSubject.trim() || state.busy.subject}>
            {state.busy.subject ? 'Extending…' : 'Extend'}
          </button>
        </form>

        {state.subjectSuggestions.length > 0 && (
          <>
            {state.subjectRounds.length > 1 && (
              <div className="rounds small">
                <button
                  className="link"
                  disabled={state.roundIndex === 0}
                  onClick={() => dispatch({ type: 'selectRound', index: state.roundIndex - 1 })}
                >
                  ‹
                </button>
                round {state.roundIndex + 1}/{state.subjectRounds.length}
                <button
                  className="link"
                  disabled={state.roundIndex === state.subjectRounds.length - 1}
                  onClick={() => dispatch({ type: 'selectRound', index: state.roundIndex + 1 })}
                >
                  ›
                </button>
                <span className="muted ellipsis">“{state.subjectRounds[state.roundIndex].instruction}”</span>
              </div>
            )}
            {/* Process 3 — Select subject suggestion */}
            <ul className="suggestions">
              {state.subjectSuggestions.map((sug) => (
                <li
                  key={sug}
                  className={sug === state.subjectPrompt ? 'active' : ''}
                  onClick={() => dispatch({ type: 'selectSubject', subject: sug })}
                  title="Use this subject in the prompt editor"
                >
                  {sug}
                </li>
              ))}
            </ul>
            {/* Process 2 — Steer subject suggestions */}
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                if (state.steeringInstruction.trim()) actions.steerSubject();
              }}
            >
              <input
                placeholder="Steer, e.g. “make it more playful”"
                value={state.steeringInstruction}
                onChange={(e) => set({ steeringInstruction: e.target.value })}
              />
              <button disabled={!state.steeringInstruction.trim() || state.busy.steer}>
                {state.busy.steer ? 'Steering…' : 'Steer'}
              </button>
            </form>
          </>
        )}
      </section>

      {/* Process 5 — Style extension */}
      <section>
        <h2>2 · Style</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (state.atomicStyle.trim() && state.subjectSuggestions.length) actions.extendStyle();
          }}
        >
          <input
            placeholder={state.subjectSuggestions.length ? 'Short style, e.g. “dreamy watercolor”' : 'Extend a subject first'}
            value={state.atomicStyle}
            disabled={!state.subjectSuggestions.length}
            onChange={(e) => set({ atomicStyle: e.target.value })}
          />
          <button disabled={!state.atomicStyle.trim() || !state.subjectSuggestions.length || state.busy.style}>
            {state.busy.style ? 'Styling…' : 'Extend'}
          </button>
        </form>
        {state.styledPrompts.length > 0 && (
          <>
            {/* Process 6 — Select styled prompt */}
            <ul className="suggestions">
              {state.styledPrompts.map((p) => (
                <li
                  key={p}
                  className={p === state.imagePrompt ? 'active' : ''}
                  onClick={() => dispatch({ type: 'setImagePrompt', imagePrompt: p, keepVersion: true })}
                >
                  {p}
                </li>
              ))}
            </ul>
            <button className="link small" onClick={() => setShowExamples(!showExamples)}>
              {showExamples ? 'Hide' : 'Show'} {state.retrievedExamples.length} retrieved community examples
            </button>
            {showExamples && (
              <ol className="examples small">
                {state.retrievedExamples.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      {/* Process 7 / 15 / 8 — Prompt editor, negative prompt, settings, generate */}
      <section>
        <h2>
          3 · Prompt
          <button
            className="link small right-btn"
            disabled={!state.imagePromptVersions.length}
            onClick={() => dispatch({ type: 'undoImagePrompt' })}
            title="Restore the previous version of the prompt"
          >
            ↶ undo ({state.imagePromptVersions.length})
          </button>
        </h2>
        <textarea
          rows={5}
          placeholder="Image prompt"
          value={state.imagePrompt}
          className={state.busy.integrate ? 'pulsing' : ''}
          onFocus={() => setEditStart(state.imagePrompt)}
          onChange={(e) => dispatch({ type: 'setImagePrompt', imagePrompt: e.target.value, keepVersion: false })}
          onBlur={() => {
            if (editStart !== null && editStart !== state.imagePrompt && editStart)
              dispatch({ type: 'set', patch: { imagePromptVersions: [...state.imagePromptVersions, editStart] } });
            setEditStart(null);
          }}
        />
        {state.busy.integrate && <div className="small muted">Integrating modifier…</div>}
        <label className="small muted">Negative prompt</label>
        <textarea
          rows={2}
          value={state.negativePrompt}
          onChange={(e) => set({ negativePrompt: e.target.value })}
        />
        <div className="settings">
          <label>
            Images
            <input
              type="number"
              min={1}
              max={8}
              value={s.batchSize}
              onChange={(e) => set({ generationSettings: { ...s, batchSize: Number(e.target.value) } })}
            />
          </label>
          <label>
            Aspect
            <select
              value={s.aspect}
              onChange={(e) => set({ generationSettings: { ...s, aspect: e.target.value as typeof s.aspect } })}
            >
              <option value="square">square</option>
              <option value="landscape">landscape</option>
              <option value="portrait">portrait</option>
            </select>
          </label>
          <label>
            Variation
            <select
              value={s.variation}
              onChange={(e) => set({ generationSettings: { ...s, variation: e.target.value as typeof s.variation } })}
            >
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
            </select>
          </label>
          <label>
            Seed
            <input
              type="number"
              value={s.seed}
              onChange={(e) => set({ generationSettings: { ...s, seed: Number(e.target.value) } })}
            />
          </label>
        </div>
        <button
          className="primary"
          disabled={!state.imagePrompt.trim() || state.busy.generate}
          onClick={actions.generate}
        >
          {state.busy.generate ? `Generating ${s.batchSize} image(s)…` : 'Generate images'}
        </button>
      </section>
    </aside>
  );
}
