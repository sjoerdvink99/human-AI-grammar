/**
 * System X — a route-planning workbench implementing design.json.
 *
 * Layout: a left rail with the flows that set up state (process 1, 6, 3), a
 * centre canvas owning the route artifact (route_1 / route_2 / route_3) where
 * process-5 selection happens directly on the graph, and a right rail with the
 * model candidates (process 2, 4) and the revision loop (process 5).
 */
import { useState } from 'react';
import { useSystem } from './state/store';
import { TargetPanel } from './components/TargetPanel';
import { ConstraintsPanel } from './components/ConstraintsPanel';
import { ManualDecompose } from './components/ManualDecompose';
import { CandidatePanel } from './components/CandidatePanel';
import { RevisePanel } from './components/RevisePanel';
import { RouteView } from './components/RouteView';
import { VersionRail } from './components/VersionRail';
import { ProcessLog } from './components/ProcessLog';

type LeftTab = 'target' | 'constraints' | 'manual';
type RightTab = 'candidates' | 'revise' | 'log';

export default function App() {
  const sys = useSystem();
  const { state, comparedVersion } = sys;
  const [left, setLeft] = useState<LeftTab>('target');
  const [right, setRight] = useState<RightTab>('candidates');

  const current = state.route_2 ?? state.route_1;
  const currentLabel = state.route_2 ? `route_2 · round ${state.round}` : 'route_1';

  return (
    <div className="app">
      <header className="top">
        <h1>System X</h1>
        <p>route-planning workbench · implements design.json</p>
        <div className="spacer" />
        {state.triage && (
          <span className={`pill ${state.triage.ai_eligibility_1}`}>
            {state.triage.ai_eligibility_1.replace('_', ' ')}
          </span>
        )}
        <button className="link" type="button" onClick={() => sys.reset()}>
          reset
        </button>
      </header>

      {state.error && (
        <div className="banner error" role="alert">
          {state.error}
          <button className="link" type="button" onClick={() => sys.clearError()}>
            dismiss
          </button>
        </div>
      )}

      <div className="columns">
        <aside className="col left">
          <nav className="tabs">
            <button className={left === 'target' ? 'on' : ''} onClick={() => setLeft('target')}>
              1 Target
            </button>
            <button
              className={left === 'constraints' ? 'on' : ''}
              onClick={() => setLeft('constraints')}
            >
              6 Constraints
            </button>
            <button className={left === 'manual' ? 'on' : ''} onClick={() => setLeft('manual')}>
              3 Manual
            </button>
          </nav>
          {left === 'target' && <TargetPanel sys={sys} />}
          {left === 'constraints' && <ConstraintsPanel sys={sys} />}
          {left === 'manual' && <ManualDecompose sys={sys} />}
        </aside>

        <main className="col centre">
          <div className="canvas-head">
            <h2>{currentLabel}</h2>
            <VersionRail sys={sys} />
          </div>
          <div className={`canvas ${comparedVersion ? 'split' : ''}`}>
            <RouteView
              route={current}
              selectable={Boolean(state.route_2)}
              selected={state.problematic_molecules_1}
              onToggle={(id) => {
                sys.toggleProblematic(id);
                setRight('revise');
              }}
              caption={currentLabel}
            />
            {comparedVersion && (
              <RouteView
                route={comparedVersion.route}
                caption={`${comparedVersion.key} · ${comparedVersion.origin}`}
              />
            )}
          </div>
          {state.route_2 && (
            <p className="hint centre-hint">
              Click a node to add it to <code>problematic_molecules_1</code>* (process 5).
            </p>
          )}
          {state.route_3 && (
            <div className="banner ok">
              <code>route_3</code> confirmed · {state.route_3.steps.length} steps
            </div>
          )}
        </main>

        <aside className="col right">
          <nav className="tabs">
            <button
              className={right === 'candidates' ? 'on' : ''}
              onClick={() => setRight('candidates')}
            >
              2/4 Candidates
            </button>
            <button className={right === 'revise' ? 'on' : ''} onClick={() => setRight('revise')}>
              5 Revise
            </button>
            <button className={right === 'log' ? 'on' : ''} onClick={() => setRight('log')}>
              Log
            </button>
          </nav>
          {right === 'candidates' && <CandidatePanel sys={sys} />}
          {right === 'revise' && <RevisePanel sys={sys} />}
          {right === 'log' && <ProcessLog sys={sys} />}
        </aside>
      </div>
    </div>
  );
}
