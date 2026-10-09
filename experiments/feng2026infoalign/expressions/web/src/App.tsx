import { useEffect, useReducer, useState } from 'react';
import { loadState, reducer, saveState } from './state';
import { StoryStep } from './components/StoryStep';
import { VisualsStep } from './components/VisualsStep';
import { StyleStep } from './components/StyleStep';
import { LayoutStep } from './components/LayoutStep';
import { InfographicStep } from './components/InfographicStep';

const STEPS = ['Story', 'Visuals', 'Style & icons', 'Layout', 'Infographic'] as const;

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  const [step, setStep] = useState(0);
  useEffect(() => saveState(state), [state]);

  const enabled = [
    true,
    state.story_units.length > 0,
    state.highlights.length + state.icon_keywords.length > 0,
    state.style !== null,
    state.infographic !== null,
  ];
  const next = () => setStep((s) => Math.min(STEPS.length - 1, s + 1));

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">text → infographic</span>
        <nav>
          {STEPS.map((s, i) => (
            <button key={s} className={`tab ${i === step ? 'active' : ''}`} disabled={!enabled[i]} onClick={() => setStep(i)}>
              <span className="num">{i + 1}</span> {s}
            </button>
          ))}
        </nav>
        <button
          className="small"
          onClick={() => {
            if (confirm('Start over? This clears the current project.')) {
              dispatch({ type: 'reset' });
              setStep(0);
            }
          }}
        >
          New project
        </button>
      </header>
      <main>
        {step === 0 && <StoryStep state={state} dispatch={dispatch} onNext={next} />}
        {step === 1 && <VisualsStep state={state} dispatch={dispatch} onNext={next} />}
        {step === 2 && <StyleStep state={state} dispatch={dispatch} onNext={next} />}
        {step === 3 && <LayoutStep state={state} dispatch={dispatch} onNext={next} />}
        {step === 4 && <InfographicStep state={state} dispatch={dispatch} />}
      </main>
    </div>
  );
}
