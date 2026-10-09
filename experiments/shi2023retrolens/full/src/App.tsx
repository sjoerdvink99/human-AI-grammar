/**
 * System X — one application holding the design's six processes.
 *
 * Left column: process 1 (target and allocation) and process 6 (constraints).
 * Centre: the route artifact, with its version history.
 * Right column: process 2 and 4 (AI planner and alternatives), process 3 (manual deconstruction),
 * process 5 (revision). They are tabs over the same selected molecule, so the representations each
 * process needs are available together with the route.
 */
import { useState } from 'react';
import { findNode } from '../shared/route';
import { AlternativesSidebar } from './components/AlternativesSidebar';
import { ConstraintsPanel } from './components/ConstraintsPanel';
import { ManualDeconstruction } from './components/ManualDeconstruction';
import { ProcessTrace } from './components/ProcessTrace';
import { RevisionPanel } from './components/RevisionPanel';
import { RouteTree } from './components/RouteTree';
import { TargetPanel } from './components/TargetPanel';
import { store, useAppState } from './state/useStore';

type Tab = 'ai' | 'manual' | 'revise';

export default function App() {
  const state = useAppState();
  const [tab, setTab] = useState<Tab>('ai');
  const route = state.routeHistory[state.routeIndex];
  const selectedNode = route && state.selectedNodeId ? findNode(route, state.selectedNodeId) : undefined;
  const selectedAssessment = state.selectedNodeId ? state.nodeAssessments[state.selectedNodeId] : undefined;

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>System X</h1>
          <p>
            Interactive retrosynthetic route construction — manual deconstruction, AI-generated
            routes, and ranked revisions.
          </p>
        </div>
        <div className="header-actions">
          {route && (
            <span className="version-chip">
              {route.version} · revision {route.revision}
            </span>
          )}
          <button type="button" className="ghost" onClick={() => store.reset()}>
            Reset session
          </button>
        </div>
      </header>

      <div className="columns">
        <aside className="column left">
          <TargetPanel />
          <ConstraintsPanel />
        </aside>

        <main className="column centre">
          {route ? (
            <>
              <div className="route-toolbar">
                <span className="label inline">route versions</span>
                <div className="version-list">
                  {state.routeHistory.map((version, i) => (
                    <button
                      key={i}
                      type="button"
                      className={i === state.routeIndex ? 'toggle on' : 'toggle'}
                      title={version.note ?? 'initial route'}
                      onClick={() => store.viewRouteVersion(i)}
                    >
                      {version.version}.{version.revision}
                    </button>
                  ))}
                </div>
                {state.routeIndex < state.routeHistory.length - 1 && (
                  <span className="field-note">
                    viewing an earlier version — acting here discards the later ones
                  </span>
                )}
                {route.note && <span className="field-note">{route.note}</span>}
              </div>
              <div className="route-canvas">
                <RouteTree
                  root={route.root}
                  nodeAssessments={state.nodeAssessments}
                  selectedNodeId={state.selectedNodeId}
                  problems={state.problematic_molecules_1}
                  onSelect={(id) => store.selectNode(id)}
                />
              </div>
              <div className="legend">
                <span className="legend-item node-available">available — no deconstruction needed</span>
                <span className="legend-item node-ai-eligible">AI-eligible</span>
                <span className="legend-item node-too-complex">too complex for AI</span>
                <span className="legend-item node-internal">already deconstructed</span>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <h2>No route yet</h2>
              <p>Submit a target molecule on the left to build `route_1`.</p>
            </div>
          )}
        </main>

        <aside className="column right">
          <nav className="tabs">
            <button type="button" className={tab === 'ai' ? 'tab on' : 'tab'} onClick={() => setTab('ai')}>
              AI routes
            </button>
            <button type="button" className={tab === 'manual' ? 'tab on' : 'tab'} onClick={() => setTab('manual')}>
              Manual step
            </button>
            <button type="button" className={tab === 'revise' ? 'tab on' : 'tab'} onClick={() => setTab('revise')}>
              Revise
            </button>
          </nav>
          {tab === 'ai' && (
            <AlternativesSidebar selectedNode={selectedNode} selectedAssessment={selectedAssessment} />
          )}
          {tab === 'manual' &&
            (selectedNode ? (
              <ManualDeconstruction node={selectedNode} />
            ) : (
              <section className="panel">
                <h2>3 · Deconstruct by hand</h2>
                <p className="field-note">Select a molecule in the tree.</p>
              </section>
            ))}
          {tab === 'revise' && <RevisionPanel selectedNode={selectedNode} />}
        </aside>
      </div>

      <ProcessTrace />
    </div>
  );
}
