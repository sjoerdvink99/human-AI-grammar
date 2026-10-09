import { useEffect } from 'react';
import { Canvas } from './components/Canvas.tsx';
import { Toolbar, TOOL_KEYS } from './components/Toolbar.tsx';
import { ContextBar } from './components/ContextBar.tsx';
import { SidePanel } from './components/SidePanel.tsx';
import { Timeline } from './components/Timeline.tsx';
import { Composer } from './components/Composer.tsx';
import { useStore } from './store.ts';
import { useToasts } from './notify.ts';

function PageTabs() {
  const pages = useStore((s) => s.pages);
  const pageId = useStore((s) => s.pageId);
  const s = useStore();
  return (
    <div className="tabs">
      <span className="brand">System X</span>
      {pages.map((p) => (
        <button
          key={p.id}
          className={p.id === pageId ? 'tab active' : 'tab'}
          onClick={() => s.switchPage(p.id)}
          onDoubleClick={() => {
            const name = prompt('Page name', p.name);
            if (name) s.renamePage(p.id, name);
          }}
          title={p.branchedFrom ? `Branched from moment ${p.branchedFrom.moment + 1}` : 'Double-click to rename'}
        >
          {p.branchedFrom && '⑂ '}
          {p.name}
        </button>
      ))}
      <button className="tab add" onClick={s.newBlankPage} title="New blank page">
        +
      </button>
      <span className="spacer" />
      <button className={s.timelineOpen ? 'active' : ''} onClick={() => s.set('timelineOpen', !s.timelineOpen)}>
        ⏱ History
      </button>
    </div>
  );
}

export function App() {
  const timelineOpen = useStore((s) => s.timelineOpen);
  const composerOpen = useStore((s) => s.composerOpen);
  const toasts = useToasts((t) => t.toasts);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = TOOL_KEYS[e.key.toLowerCase()];
      if (t) useStore.getState().setTool(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <PageTabs />
      <div className="main">
        <Toolbar />
        <div className="center">
          <ContextBar />
          <Canvas />
          {timelineOpen && <Timeline />}
        </div>
        <SidePanel />
      </div>
      {composerOpen && <Composer />}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
