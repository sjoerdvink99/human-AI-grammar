import { useEffect, useState } from 'react';
import { loadSample, parseCsv } from './lib/api.ts';
import { PlanContext, usePlanStore } from './state.ts';
import { GoalPanel } from './components/GoalPanel.tsx';
import { ProposalReview } from './components/ProposalReview.tsx';
import { WorkflowPanel } from './components/WorkflowPanel.tsx';
import { AddStep } from './components/AddStep.tsx';
import { VersionTreePanel } from './components/VersionTree.tsx';
import { StepDetail } from './components/StepDetail.tsx';
import { ExplainMode } from './components/ExplainMode.tsx';

type Mode = 'plan' | 'explain';

export function App() {
  const store = usePlanStore();
  const { state, update } = store;
  const [mode, setMode] = useState<Mode>('plan');
  const [dsError, setDsError] = useState<string | null>(null);

  useEffect(() => {
    if (!state.dataset) loadSample().then((dataset) => update({ dataset })).catch((e) => setDsError(String(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      update({ dataset: parseCsv(f.name, await f.text()) });
      setDsError(null);
    } catch (e) {
      setDsError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <PlanContext.Provider value={store}>
      <header>
        <h1>System X <span className="muted">analysis planner</span></h1>
        <nav className="segmented">
          <button className={mode === 'plan' ? 'on' : ''} onClick={() => setMode('plan')}>Plan from a goal</button>
          <button className={mode === 'explain' ? 'on' : ''} onClick={() => setMode('explain')}>Explain a pipeline</button>
        </nav>
        <div className="dataset">
          {state.dataset ? (
            <span title={state.dataset.columns.join(', ')}>
              <b>{state.dataset.name}</b> · {state.dataset.rows.length} rows · {state.dataset.columns.length} columns
            </span>
          ) : (
            <span className="muted">no dataset</span>
          )}
          <label className="button">
            Upload CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          <button className="link" onClick={() => loadSample().then((dataset) => update({ dataset }))}>sample</button>
          {dsError && <span className="error inline">{dsError}</span>}
        </div>
      </header>
      {mode === 'plan' ? (
        <main className="plan-grid">
          <div className="col"><GoalPanel /></div>
          <div className="col">
            {state.proposal && <ProposalReview />}
            {state.r8 && !state.proposal && (
              <>
                <WorkflowPanel />
                <AddStep />
                <VersionTreePanel />
              </>
            )}
            {!state.r8 && !state.proposal && <section className="panel empty">Write a request and press “Plan analysis”. The proposed steps will appear here.</section>}
          </div>
          <div className="col">
            {state.r8 && state.selectedStep && !state.proposal ? <StepDetail /> : <section className="panel empty">Select a step in the workflow to write, run and refine its code.</section>}
          </div>
        </main>
      ) : (
        <ExplainMode dataset={state.dataset} />
      )}
    </PlanContext.Provider>
  );
}
