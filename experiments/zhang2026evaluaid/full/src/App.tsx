import { useCallback, useEffect, useState } from 'react';
import type { AppState } from '../shared/types';
import { api } from './api';
import SetupView from './components/SetupView';
import EssayList from './components/EssayList';
import GradingCanvas from './components/GradingCanvas';
import EssayView from './components/EssayView';
import RubricPanel from './components/RubricPanel';
import ComparisonPanel from './components/ComparisonPanel';
import ScoresPanel from './components/ScoresPanel';
import FeedbackPanel from './components/FeedbackPanel';

type Tab = 'rubric' | 'compare' | 'score' | 'feedback';

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'setup' | 'grade'>('setup');
  // current_essay_1 and active_consideration_1 (UI selection state)
  const [currentEssayId, setCurrentEssayId] = useState<string | null>(null);
  const [activeConsiderationId, setActiveConsiderationId] = useState<string | null>(null);
  // essay_snippets_1* and rubric_snippets_1* (feedback selections)
  const [essaySnippets, setEssaySnippets] = useState<string[]>([]);
  const [rubricSnippets, setRubricSnippets] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>('rubric');
  const [benchmarking, setBenchmarking] = useState(false);

  const run = useCallback(async (p: Promise<AppState>) => {
    try {
      setError(null);
      const s = await p;
      setState(s);
      return s;
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    api.state().then((s) => {
      setState(s);
      if (s.mapping.status === 'done' && s.essays.length) setView('grade');
    });
  }, []);

  // Poll while process 1 runs in the background.
  const mappingBusy = state?.mapping.status === 'decomposing' || state?.mapping.status === 'extracting';
  useEffect(() => {
    if (!mappingBusy) return;
    const t = setInterval(() => api.state().then(setState), 1500);
    return () => clearInterval(t);
  }, [mappingBusy]);

  useEffect(() => {
    if (state && view === 'grade' && !currentEssayId && state.essays[0]) setCurrentEssayId(state.essays[0].id);
    if (state && currentEssayId && !state.essays.some((e) => e.id === currentEssayId)) setCurrentEssayId(state.essays[0]?.id ?? null);
  }, [state, view, currentEssayId]);

  // Feedback selections belong to the open essay.
  useEffect(() => {
    setEssaySnippets([]);
    setRubricSnippets([]);
  }, [currentEssayId]);

  if (!state) return <div className="loading-screen">Loading…</div>;

  const currentEssay = state.essays.find((e) => e.id === currentEssayId) ?? null;

  const chooseBaseline = async (id: string | null) => {
    setBenchmarking(true);
    setState({ ...state, baselineEssayId: id, similarityScores: id ? state.similarityScores : [] });
    await run(api.baseline(id));
    setBenchmarking(false);
  };

  const addEssaySnippet = (t: string) => {
    const s = t.trim();
    if (s && !essaySnippets.includes(s)) setEssaySnippets([...essaySnippets, s]);
    setTab('feedback');
  };
  const toggleRubricSnippet = (t: string) =>
    setRubricSnippets(rubricSnippets.includes(t) ? rubricSnippets.filter((x) => x !== t) : [...rubricSnippets, t]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <strong>System X</strong> <span className="muted">rubric-aligned grading</span>
        </div>
        <nav>
          <button className={view === 'setup' ? 'tab active' : 'tab'} onClick={() => setView('setup')}>
            1 · Setup &amp; mapping
          </button>
          <button
            className={view === 'grade' ? 'tab active' : 'tab'}
            disabled={state.considerations.length === 0}
            onClick={() => setView('grade')}
          >
            2 · Grade
          </button>
        </nav>
        <div className="status">
          {mappingBusy && (
            <span className="spinner-text">
              <span className="spinner" /> Mapping rubric… {state.mapping.status === 'extracting' && `${state.mapping.done}/${state.mapping.total} essays`}
            </span>
          )}
        </div>
      </header>
      {error && (
        <div className="error-bar" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}

      {view === 'setup' ? (
        <SetupView state={state} run={run} onStartGrading={() => setView('grade')} />
      ) : (
        <main className="grade-layout">
          <aside className="left">
            <EssayList state={state} currentEssayId={currentEssayId} onSelect={setCurrentEssayId} />
            <GradingCanvas
              state={state}
              currentEssayId={currentEssayId}
              busy={benchmarking}
              onOpen={setCurrentEssayId}
              onClearBaseline={() => chooseBaseline(null)}
            />
          </aside>
          <section className="centre">
            {currentEssay ? (
              <EssayView
                state={state}
                essay={currentEssay}
                activeConsiderationId={activeConsiderationId}
                onSelectConsideration={setActiveConsiderationId}
                onSetBaseline={() => chooseBaseline(currentEssay.id)}
                benchmarking={benchmarking}
                onAddSnippet={addEssaySnippet}
                essaySnippets={essaySnippets}
              />
            ) : (
              <div className="empty">Select an essay.</div>
            )}
          </section>
          <aside className="right">
            <div className="tabs">
              {(['rubric', 'compare', 'score', 'feedback'] as Tab[]).map((t) => (
                <button key={t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)}>
                  {{ rubric: 'Rubric', compare: 'Compare', score: 'Score', feedback: 'Feedback' }[t]}
                  {t === 'feedback' && essaySnippets.length + rubricSnippets.length > 0 && (
                    <span className="badge">{essaySnippets.length + rubricSnippets.length}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="panel-body">
              {tab === 'rubric' && (
                <RubricPanel
                  state={state}
                  essayId={currentEssayId}
                  activeConsiderationId={activeConsiderationId}
                  onSelectConsideration={setActiveConsiderationId}
                  rubricSnippets={rubricSnippets}
                  onToggleRubricSnippet={toggleRubricSnippet}
                />
              )}
              {/* ComparisonPanel stays mounted so the comparison is generated whenever an essay is viewed with a baseline. */}
              <div style={{ display: tab === 'compare' ? 'block' : 'none' }}>
                <ComparisonPanel state={state} essay={currentEssay} benchmarking={benchmarking} />
              </div>
              {tab === 'score' && currentEssay && <ScoresPanel state={state} essay={currentEssay} run={run} />}
              {tab === 'feedback' && currentEssay && (
                <FeedbackPanel
                  state={state}
                  essay={currentEssay}
                  run={run}
                  essaySnippets={essaySnippets}
                  setEssaySnippets={setEssaySnippets}
                  rubricSnippets={rubricSnippets}
                  setRubricSnippets={setRubricSnippets}
                  onOpenRubric={() => setTab('rubric')}
                />
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
