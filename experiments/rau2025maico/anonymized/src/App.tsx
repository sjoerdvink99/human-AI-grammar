import { useState } from 'react';
import { GenerateTab } from './tabs/GenerateTab.tsx';
import { ExploreTab } from './tabs/ExploreTab.tsx';
import { GroupTab } from './tabs/GroupTab.tsx';
import { RecombineTab } from './tabs/RecombineTab.tsx';
import { EditTab } from './tabs/EditTab.tsx';
import { RunsTable } from './components/RunsTable.tsx';
import { currentVariants, initialState, usePersistentState } from './state.ts';

const TABS = [
  ['generate', '1 · Generate'],
  ['explore', '2 · Explore & run'],
  ['group', '3 · Group'],
  ['recombine', '4 · Recombine'],
  ['edit', '5 · Bulk edit'],
  ['reseed', '6 · Runs & reseed'],
] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const [state, setState] = usePersistentState();
  const [tab, setTab] = useState<Tab>('generate');
  const variants = currentVariants(state);

  // P6 [human select] r12 -> r1_2: a run becomes the new seed, then the user specifies r2_2 on the Generate tab
  const reseed = (runId: string) => {
    const run = state.runs.find((r) => r.id === runId);
    if (!run) return;
    setState((s) => ({ ...s, seed: { code: run.code, origin: { fromRun: run.id } } }));
    setTab('generate');
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="sub">explore many model-written variants of a program</span></h1>
        <div className="status">
          {state.rounds.length} round{state.rounds.length === 1 ? '' : 's'} · {variants.length} variants · {state.runs.length} runs
          <button
            className="link"
            onClick={() => {
              if (confirm('Clear all rounds, variants and runs?')) setState(initialState);
            }}
          >
            reset
          </button>
        </div>
      </header>
      <nav>
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'generate' && <GenerateTab state={state} setState={setState} />}
        {tab === 'explore' && <ExploreTab state={state} setState={setState} onReseed={reseed} />}
        {tab === 'group' && <GroupTab state={state} />}
        {tab === 'recombine' && <RecombineTab state={state} setState={setState} />}
        {tab === 'edit' && <EditTab state={state} setState={setState} />}
        {tab === 'reseed' && (
          <section className="panel">
            <h2>
              Runs <span className="id">r12</span>
            </h2>
            <p className="hint">Pick a run to use its program as the next seed <span className="id">r1_2</span>; you then adjust the request and generate a new round.</p>
            <RunsTable runs={state.runs} onReseed={(r) => reseed(r.id)} />
          </section>
        )}
      </main>
    </div>
  );
}
