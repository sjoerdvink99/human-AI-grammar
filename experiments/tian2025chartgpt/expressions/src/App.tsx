import { useState } from 'react';
import { ExploreView } from './views/ExploreView.tsx';
import { CuratorView } from './views/CuratorView.tsx';
import { TrainView } from './views/TrainView.tsx';

type Mode = 'explore' | 'curate' | 'train';

export function App() {
  const [mode, setMode] = useState<Mode>('explore');
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          System&nbsp;X <span className="muted">— charts from natural language, step by step</span>
        </div>
        <nav className="tabs">
          {(
            [
              ['explore', 'Explore'],
              ['curate', 'Curate dataset'],
              ['train', 'Train model'],
            ] as [Mode, string][]
          ).map(([m, label]) => (
            <button key={m} className={mode === m ? 'tab active' : 'tab'} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {/* keep every mode mounted so state survives switching tabs */}
      <div style={{ display: mode === 'explore' ? 'contents' : 'none' }}>
        <ExploreView />
      </div>
      <div style={{ display: mode === 'curate' ? 'contents' : 'none' }}>
        <CuratorView onGoTrain={() => setMode('train')} />
      </div>
      <div style={{ display: mode === 'train' ? 'contents' : 'none' }}>
        <TrainView active={mode === 'train'} />
      </div>
    </div>
  );
}
