import { useRef, useState } from 'react';
import { useSession } from './store';
import { GraphView } from './components/GraphView';
import { Inspector } from './components/Inspector';
import { SelectionPanel } from './components/SelectionPanel';
import { ComparePanel } from './components/ComparePanel';
import { StartPanel } from './components/StartPanel';

export function App() {
  const { state, dispatch, getNode } = useSession();
  const [starting, setStarting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const primary = state.selection.length === 1 ? getNode(state.selection[0]) : undefined;
  const empty = state.graph.nodes.length === 0;

  const exportSession = () => {
    const { jobs: _j, ...data } = state;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'system-x-session.json';
    a.click();
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span>chart exploration graph</span></h1>
        <div className="row">
          <button onClick={() => setStarting(true)}>+ New start chart</button>
          <button onClick={exportSession} disabled={empty}>Export</button>
          <button onClick={() => fileRef.current?.click()}>Import</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                dispatch({ type: 'load', state: JSON.parse(await f.text()) });
              } catch (err) {
                alert(`Could not import: ${(err as Error).message}`);
              }
              e.target.value = '';
            }}
          />
          <button
            className="danger"
            disabled={empty}
            onClick={() => confirm('Clear the whole graph?') && dispatch({ type: 'reset' })}
          >
            Clear
          </button>
        </div>
      </header>
      <main>
        <section className="main-left">
          <GraphView />
          <Jobs />
        </section>
        <aside className="main-right">
          {(empty || starting) && <StartPanel onDone={empty ? undefined : () => setStarting(false)} />}
          {!starting && primary && <Inspector node={primary} />}
          {!starting && state.selection.length > 1 && <SelectionPanel />}
          {!starting && state.comparisons.map((c, i) => <ComparePanel key={i} comparison={c} index={i} />).reverse()}
          {!starting && !empty && state.selection.length === 0 && (
            <div className="panel hint">
              Click a chart in the graph to inspect and change it. Shift/⌘-click several charts to combine, blend or compare them.
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

function Jobs() {
  const { state, dispatch } = useSession();
  if (!state.jobs.length) return null;
  return (
    <div className="jobs">
      {state.jobs.map((j) => (
        <div key={j.id} className={`job ${j.error ? 'failed' : ''}`}>
          {j.error ? '⚠' : <span className="spinner" />} {j.label}
          {j.error && (
            <>
              <div className="job-error">{j.error}</div>
              <button onClick={() => dispatch({ type: 'dismissJob', id: j.id })}>Dismiss</button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
