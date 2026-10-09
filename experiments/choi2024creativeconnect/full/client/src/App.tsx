import { useEffect, useReducer, useState } from 'react';
import type { Draft } from '../../shared/types.ts';
import { MoodBoard } from './MoodBoard.tsx';
import { ImportPanel } from './ImportPanel.tsx';
import { KeywordsPanel } from './KeywordsPanel.tsx';
import { ResultsPanel, DraftView } from './ResultsPanel.tsx';
import { keywordItems, loadState, reducer, saveState } from './state.ts';

type Tab = 'import' | 'keywords' | 'merge';

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  const [tab, setTab] = useState<Tab>('import');
  const [zoom, setZoom] = useState<{ d: Draft; aspect: number; title: string }>();

  useEffect(() => saveState(state), [state]);

  const kws = keywordItems(state);
  const nSel = state.selection.length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System X <span>· reference recombination</span></div>
        <div className="sel-info">
          {nSel ? `${nSel} keyword${nSel > 1 ? 's' : ''} selected` : `${kws.length} keywords on board`}
          {state.selectedArrangementRef && ' · layout chosen'}
          {nSel > 0 && <button onClick={() => dispatch({ type: 'setSelection', ids: [] })}>Clear selection</button>}
          <button className="primary" disabled={nSel < 2} onClick={() => setTab('merge')}>
            Merge…
          </button>
          <button
            onClick={() => {
              if (confirm('Clear the whole mood board and all results?')) dispatch({ type: 'reset' });
            }}
          >
            Reset
          </button>
        </div>
      </header>
      <main className="main">
        <MoodBoard state={state} dispatch={dispatch} />
        <aside className="panel">
          <nav className="tabs">
            <button className={tab === 'import' ? 'on' : ''} onClick={() => setTab('import')}>
              1 · Import
            </button>
            <button className={tab === 'keywords' ? 'on' : ''} onClick={() => setTab('keywords')}>
              2 · Keywords
            </button>
            <button className={tab === 'merge' ? 'on' : ''} onClick={() => setTab('merge')}>
              3 · Merge {state.results.length ? `(${state.results.length})` : ''}
            </button>
          </nav>
          {/* Panels stay mounted so in-flight jobs survive tab switches. */}
          <div hidden={tab !== 'import'}>
            <ImportPanel dispatch={dispatch} />
          </div>
          <div hidden={tab !== 'keywords'}>
            <KeywordsPanel state={state} dispatch={dispatch} />
          </div>
          <div hidden={tab !== 'merge'}>
            <ResultsPanel state={state} dispatch={dispatch} onZoom={(d, aspect, title) => setZoom({ d, aspect, title })} />
          </div>
        </aside>
      </main>
      <footer className="legend">
        <span className="note-swatch note-extracted">extracted</span>
        <span className="note-swatch note-recommended">recommended</span>
        <span className="note-swatch note-manual">manual</span>
        <span>Click a note to select it · drag to rearrange · “Use layout” picks a reference arrangement for merging</span>
      </footer>
      {zoom && (
        <div className="lightbox" onClick={() => setZoom(undefined)}>
          <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-pair">
              <DraftView draft={zoom.d} aspect={zoom.aspect} view="sketch" />
              <DraftView draft={zoom.d} aspect={zoom.aspect} view="image" />
            </div>
            <p>{zoom.title}</p>
            <button onClick={() => setZoom(undefined)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
