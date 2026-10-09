import { useState } from 'react';
import { useStore } from './state';
import { useRunner } from './ui';
import { IdeasPanel } from './components/IdeasPanel';
import { PromptPanel } from './components/PromptPanel';
import { GeneratePanel } from './components/GeneratePanel';
import { ImageMap } from './components/ImageMap';
import { Inspector } from './components/Inspector';
import { ClusterPanel } from './components/ClusterPanel';

export function App() {
  const store = useStore();
  const runner = useRunner();
  const [stage, setStage] = useState('');
  return (
    <div className="app">
      <header className="topbar">
        <h1>System X</h1>
        <span className="muted small">from a theme to ideas, prompts and a map of generated images</span>
        <span className="grow" />
        <button className="link" onClick={() => { if (confirm('Clear the whole session?')) store.reset(); }}>New session</button>
      </header>
      {runner.error && <div className="error" role="alert">{runner.error} <button className="link" onClick={() => runner.setError(null)}>dismiss</button></div>}
      <main className="columns">
        <aside className="left">
          <IdeasPanel store={store} runner={runner} />
          <PromptPanel store={store} runner={runner} />
          <GeneratePanel store={store} runner={runner} setStage={setStage} />
        </aside>
        <ImageMap store={store} runner={runner} stage={stage} setStage={setStage} />
        <aside className="right">
          <Inspector store={store} runner={runner} analysisBusy={!!stage} />
          <ClusterPanel store={store} runner={runner} />
        </aside>
      </main>
    </div>
  );
}
