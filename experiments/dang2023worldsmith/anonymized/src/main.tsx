import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StateProvider, useApp } from './state.tsx';
import { PromptPanel } from './views/PromptPanel.tsx';
import { WorkingPanel, type Tab } from './views/WorkingPanel.tsx';
import { GraphPanel } from './views/GraphPanel.tsx';
import { SketchMode } from './views/SketchMode.tsx';
import { SceneMode } from './views/SceneMode.tsx';
import './styles.css';

type Mode = 'workspace' | 'sketch' | 'scene';

function App() {
  const { loaded } = useApp();
  const [mode, setMode] = useState<Mode>('workspace');
  const [tab, setTab] = useState<Tab>('view');
  if (!loaded) return <div className="loading">Loading…</div>;
  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <nav className="seg">
          <button className={mode === 'workspace' ? 'on' : ''} onClick={() => setMode('workspace')}>Workspace</button>
          <button className={mode === 'sketch' ? 'on' : ''} onClick={() => setMode('sketch')}>Sketch to image</button>
          <button className={mode === 'scene' ? 'on' : ''} onClick={() => setMode('scene')}>Scene composer</button>
        </nav>
      </header>
      {mode === 'workspace' && (
        <main className="workspace">
          <PromptPanel />
          <WorkingPanel tab={tab} setTab={setTab} />
          <GraphPanel onBlend={() => setTab('blend')} />
        </main>
      )}
      {mode === 'sketch' && <SketchMode />}
      {mode === 'scene' && <SceneMode />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StateProvider>
    <App />
  </StateProvider>,
);
