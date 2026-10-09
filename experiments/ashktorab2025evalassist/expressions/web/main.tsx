import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import './styles.css';
import type { ExampleCase } from '../shared/types.ts';
import { extractExample } from '../shared/tools.ts';
import { DirectMode } from './DirectMode.tsx';
import { PairwiseMode } from './PairwiseMode.tsx';
import { Examples } from './Examples.tsx';
import { emptyDirect, emptyPairwise, usePersistent, type DirectWorkspace, type PairwiseWorkspace } from './state.ts';

type Tab = 'direct' | 'pairwise' | 'examples';

function App() {
  const [tab, setTab] = usePersistent<Tab>('systemx.tab', 'examples');
  const [direct, setDirect] = usePersistent<DirectWorkspace>('systemx.direct', emptyDirect);
  const [pairwise, setPairwise] = usePersistent<PairwiseWorkspace>('systemx.pairwise', emptyPairwise);
  const [toast, setToast] = useState<string | null>(null);

  function loadExample(ex: ExampleCase) {
    const x = extractExample(ex); // [tool extract]
    if (x.mode === 'direct') {
      setDirect((w) => ({ ...w, criteria: x.criteria, responses: x.responses, expected: x.responses.map(() => null) }));
      setTab('direct');
    } else {
      setPairwise((w) => ({ ...w, criteria: x.criteria, responses: x.responses, expectedRanks: x.responses.map(() => null) }));
      setTab('pairwise');
    }
    setToast(`Loaded “${ex.title}”. Add context and expected labels, then evaluate.`);
    setTimeout(() => setToast(null), 5000);
  }

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          System X <span className="muted">· judge criteria workbench</span>
        </div>
        <nav className="tabs">
          {(
            [
              ['direct', 'Direct assessment'],
              ['pairwise', 'Pairwise comparison'],
              ['examples', 'Examples'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {toast && <div className="toast">{toast}</div>}
      {tab === 'direct' && <DirectMode ws={direct} setWs={setDirect} />}
      {tab === 'pairwise' && <PairwiseMode ws={pairwise} setWs={setPairwise} />}
      {tab === 'examples' && <Examples onUse={loadExample} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
