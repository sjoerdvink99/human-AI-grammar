import { useState } from 'react';
import { currentOf, useAppState } from './state.ts';
import { SourcesView } from './components/SourcesView.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { DirectView } from './components/DirectView.tsx';
import { VisualizeView } from './components/VisualizeView.tsx';
import { BoardView } from './components/BoardView.tsx';

type Step = 'sources' | 'explore' | 'direct' | 'visualize' | 'board';

export function App() {
  const { state, patch, reset } = useAppState();
  const [step, setStep] = useState<Step>('sources');

  const steps: { id: Step; label: string; done: boolean; note: string }[] = [
    { id: 'sources', label: '1 Sources', done: state.selections.length > 0, note: `${state.selections.length} selected` },
    { id: 'explore', label: '2 Explore ideas', done: !!state.idea, note: currentOf(state.idea)?.title ?? 'many ideas → pick one' },
    { id: 'direct', label: '3 Direct a concept', done: !!state.concept, note: currentOf(state.concept)?.title ?? 'your attributes → one concept' },
    { id: 'visualize', label: '4 Visualize', done: !!(state.ideaVisual.composed || state.conceptVisual.composed || state.copyVisual), note: 'images and copy' },
    { id: 'board', label: '5 Board', done: !!state.board, note: 'compose the result' },
  ];

  return (
    <div className="app">
      <nav className="sidebar">
        <h1>Concept Studio</h1>
        {steps.map((s) => (
          <button key={s.id} className={`step ${step === s.id ? 'active' : ''} ${s.done ? 'done' : ''}`} onClick={() => setStep(s.id)}>
            <span>{s.label}</span>
            <small>{s.note}</small>
          </button>
        ))}
        <p className="muted small">Steps 2 and 3 are two alternative routes from the same selected sources; you can use either or both.</p>
        <button
          className="reset"
          onClick={() => {
            if (confirm('Start over? This clears the current project.')) {
              reset();
              setStep('sources');
            }
          }}
        >
          Start over
        </button>
      </nav>
      <main>
        {step === 'sources' && <SourcesView state={state} patch={patch} onContinue={() => setStep('explore')} />}
        {step === 'explore' && <ExploreView state={state} patch={patch} onVisualize={() => setStep('visualize')} />}
        {step === 'direct' && <DirectView state={state} patch={patch} onVisualize={() => setStep('visualize')} />}
        {step === 'visualize' && <VisualizeView state={state} patch={patch} onBoard={() => setStep('board')} />}
        {step === 'board' && <BoardView state={state} patch={patch} />}
      </main>
    </div>
  );
}
