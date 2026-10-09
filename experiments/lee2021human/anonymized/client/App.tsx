import { useEffect, useState } from 'react';
import type { Weights } from '../shared/types';
import { api } from './api';
import { AssessView } from './AssessView';
import { TrainView } from './TrainView';

export function App() {
  const [tab, setTab] = useState<'train' | 'assess'>('assess');
  const [weights, setWeights] = useState<Weights | null>(null); // r4, shared by processes 1 and 2
  useEffect(() => { api('weights').then((r) => { setWeights(r.weights); if (!r.weights) setTab('train'); }); }, []);
  return (
    <div className="app">
      <header>
        <h1>System X <small>learned chart-quality checker</small></h1>
        <nav>
          <button className={tab === 'train' ? 'on' : ''} onClick={() => setTab('train')}>1 · Train model</button>
          <button className={tab === 'assess' ? 'on' : ''} onClick={() => setTab('assess')}>2 · Assess, label &amp; fix</button>
        </nav>
        <span className="status">{weights ? `Model r4 trained on ${weights.nTrain} charts` : 'No model trained'}</span>
      </header>
      <div style={{ display: tab === 'train' ? 'block' : 'none' }}><TrainView weights={weights} onWeights={(w) => { setWeights(w); }} /></div>
      <div style={{ display: tab === 'assess' ? 'block' : 'none' }}><AssessView weights={weights} /></div>
    </div>
  );
}
