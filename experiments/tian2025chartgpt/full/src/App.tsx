import { useEffect, useState } from 'react';
import type { Table, Triplet } from '../shared/types.ts';
import { getJSON } from './api.ts';
import { ChartWorkbench } from './ChartWorkbench.tsx';
import { DatasetBuilder } from './dataset/DatasetBuilder.tsx';
import { TrainingPanel } from './dataset/TrainingPanel.tsx';

type Mode = 'charts' | 'training';

export function App() {
  const [mode, setMode] = useState<Mode>('charts');
  const [weights, setWeights] = useState<{ trainedAt: string | null; exemplarCount: number } | null>(null);
  const [tables, setTables] = useState<Table[]>([]);
  const [dataset, setDataset] = useState<Triplet[] | null>(null);

  useEffect(() => {
    getJSON<typeof weights>('/api/weights').then(setWeights).catch(() => {});
    getJSON<Table[]>('/api/tables').then(setTables);
    getJSON<{ dataset: Triplet[] | null }>('/api/dataset').then((r) => setDataset(r.dataset));
  }, []);

  return (
    <div className="app">
      <header>
        <div className="brand">
          System X <span className="muted">stepwise chart generation</span>
        </div>
        <nav>
          <button className={mode === 'charts' ? 'on' : ''} onClick={() => setMode('charts')}>
            Chart generation
          </button>
          <button className={mode === 'training' ? 'on' : ''} onClick={() => setMode('training')}>
            Dataset &amp; training
          </button>
        </nav>
        {weights && (
          <div className="weights muted small" title="trained_weights_1 used by model_1">
            model_1 weights: {weights.exemplarCount} exemplars{weights.trainedAt ? ` · trained ${new Date(weights.trainedAt).toLocaleString()}` : ''}
          </div>
        )}
      </header>
      {/* keep both mounted so state survives switching modes */}
      <div style={{ display: mode === 'charts' ? 'block' : 'none' }}>
        <ChartWorkbench />
      </div>
      <div style={{ display: mode === 'training' ? 'block' : 'none' }} className="training-page">
        <h2>Construct abstract utterance dataset</h2>
        <DatasetBuilder tables={tables} onDataset={setDataset} />
        <h2>Prepare stepwise supervision and fine-tune</h2>
        <TrainingPanel dataset={dataset} onTrained={(w) => setWeights(w)} />
      </div>
    </div>
  );
}
