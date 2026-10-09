import { useEffect, useState } from 'react';
import { useStore } from './state/store';
import { DataPanel } from './components/DataPanel';
import { ChartSettingsForm } from './components/ChartSettingsForm';
import { Canvas } from './components/Canvas';
import { EditPanel } from './components/EditPanel';
import { Recommendations } from './components/Recommendations';
import { QuickEdits } from './components/QuickEdits';
import { History } from './components/History';
import { UnderTheHood } from './components/UnderTheHood';
import { SAMPLE_DATASETS } from './data/samples';
import { defaultSettings } from './authoring/settings';

export default function App() {
  const hasSource = useStore((s) => s.artboards.length > 0);
  const dataset = useStore((s) => s.dataset);
  const reset = useStore((s) => s.reset);
  const [tab, setTab] = useState<'author' | 'edit'>(hasSource ? 'edit' : 'author');

  useEffect(() => {
    if (!dataset) {
      const d = SAMPLE_DATASETS[0];
      useStore.setState({
        dataset: d,
        settings: {
          ...defaultSettings(d),
          annotations: [{ text: 'Iceland: almost all renewable', x: 'Iceland' }],
        },
      });
    }
  }, [dataset]);
  useEffect(() => setTab(hasSource ? 'edit' : 'author'), [hasSource]);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">responsive visualization authoring</span>
        <div className="spacer" />
        <button className="btn small ghost" onClick={() => confirm('Start over? This clears all artboards.') && reset()}>
          New project
        </button>
      </header>
      <aside className="left">
        <div className="tabs">
          <button className={tab === 'author' ? 'on' : ''} onClick={() => setTab('author')}>
            Author
          </button>
          <button className={tab === 'edit' ? 'on' : ''} disabled={!hasSource} onClick={() => setTab('edit')}>
            Edit
          </button>
        </div>
        {tab === 'author' ? (
          <>
            <DataPanel />
            <ChartSettingsForm />
          </>
        ) : (
          <EditPanel />
        )}
      </aside>
      <main>
        <Canvas />
        <UnderTheHood />
      </main>
      <aside className="right">
        <QuickEdits />
        {hasSource && <Recommendations />}
        {hasSource && <History />}
      </aside>
    </div>
  );
}
