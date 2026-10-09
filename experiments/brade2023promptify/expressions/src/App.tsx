import { useEffect, useState } from 'react';
import { api } from './api';
import { analyseMissing } from './analysis';
import { useStore } from './store';
import { SubjectPanel } from './components/SubjectPanel';
import { StylePanel } from './components/StylePanel';
import { PromptPanel } from './components/PromptPanel';
import { ImageCanvas } from './components/ImageCanvas';
import { Inspector } from './components/Inspector';
import { HistoryPanel } from './components/HistoryPanel';

export function App() {
  const [communityStatus, setCommunityStatus] = useState('loading');
  const reset = useStore((s) => s.reset);

  // Poll until P4 (community prompts + embeddings) is ready on the server.
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const r = await api.resources();
        if (stop) return;
        setCommunityStatus(r.community.status);
        if (r.community.status === 'loading') setTimeout(poll, 3000);
      } catch {
        if (!stop) setTimeout(poll, 3000);
      }
    };
    void poll();
    analyseMissing(); // resume analysis for images restored from a previous session
    return () => { stop = true; };
  }, []);

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">subject → style → prompt → images → keywords → prompt</span>
        <span className="grow" />
        <button className="ghost" onClick={() => { if (confirm('Clear the whole session?')) reset(); }}>New session</button>
      </header>
      <main>
        <aside className="left">
          <SubjectPanel />
          <StylePanel communityStatus={communityStatus} />
          <PromptPanel />
        </aside>
        <ImageCanvas />
        <aside className="right">
          <Inspector />
          <HistoryPanel />
        </aside>
      </main>
    </div>
  );
}
