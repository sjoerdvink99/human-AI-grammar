import { BoardView } from './components/BoardView.tsx';
import { Inspector } from './components/Inspector.tsx';
import { Timeline } from './components/Timeline.tsx';
import { Toolbar, ToolHint } from './components/Toolbar.tsx';
import { RedrawEditor } from './components/RedrawEditor.tsx';
import { RemixComposer } from './components/RemixComposer.tsx';
import { useStore } from './store.ts';

export function App() {
  const toast = useStore((s) => s.toast);
  const pending = useStore((s) => s.board.sketches.filter((k) => k.pending).length);
  return (
    <div className="app">
      <header className="topbar">
        <b>System X</b>
        <span className="muted small">tag-guided sketch canvas</span>
        {pending > 0 && <span className="busy">{pending} generating…</span>}
      </header>
      <Toolbar />
      <main className="main">
        <ToolHint />
        <BoardView />
      </main>
      <Inspector />
      <Timeline />
      <RedrawEditor />
      <RemixComposer />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
