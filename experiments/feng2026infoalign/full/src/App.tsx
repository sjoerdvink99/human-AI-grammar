import { useRef, useState } from 'react';
import { emptyProject, useProject, type Project } from './state.ts';
import { InputView } from './views/InputView.tsx';
import { StoryView } from './views/StoryView.tsx';
import { StyleView } from './views/StyleView.tsx';
import { LayoutView } from './views/LayoutView.tsx';
import { CanvasView } from './views/CanvasView.tsx';

export type ViewId = 'input' | 'story' | 'style' | 'layout' | 'canvas';

const VIEWS: { id: ViewId; label: string; ready: (p: Project) => boolean; hint: string }[] = [
  { id: 'input', label: 'Input', ready: () => true, hint: '' },
  { id: 'story', label: 'Story', ready: (p) => p.storyPieces.length > 0, hint: 'Construct a story first' },
  { id: 'style', label: 'Stylization', ready: (p) => p.storyConfirmed && p.iconKeywords.length > 0, hint: 'Generate visual encodings in the Story view first' },
  { id: 'layout', label: 'Layout', ready: (p) => !!p.style && p.icons.length > 0, hint: 'Generate icons in the Stylization view first' },
  { id: 'canvas', label: 'Canvas', ready: (p) => !!p.infographic, hint: 'Select a layout first' },
];

export default function App() {
  const store = useProject();
  const { project, replace } = store;
  const [view, setView] = useState<ViewId>(() => {
    const ready = VIEWS.filter((v) => v.ready(project));
    return ready[ready.length - 1].id;
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const saveProject = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'infographic-project.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const loadProject = async (f: File) => {
    try {
      replace({ ...emptyProject(), ...JSON.parse(await f.text()) });
      setView('input');
    } catch {
      alert('Not a valid project file.');
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◆</span> System X <span className="sub">story → infographic</span>
        </div>
        <nav className="steps">
          {VIEWS.map((v, i) => {
            const ready = v.ready(project);
            return (
              <button
                key={v.id}
                className={`step ${view === v.id ? 'active' : ''}`}
                disabled={!ready}
                title={ready ? '' : v.hint}
                onClick={() => setView(v.id)}
              >
                <span className="num">{i + 1}</span>
                {v.label}
              </button>
            );
          })}
        </nav>
        <div className="menu">
          <button className="ghost" onClick={saveProject}>Save project</button>
          <button className="ghost" onClick={() => fileRef.current?.click()}>Open…</button>
          <button
            className="ghost"
            onClick={() => {
              if (confirm('Start a new project? Unsaved work will be lost.')) {
                replace(emptyProject());
                setView('input');
              }
            }}
          >
            New
          </button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && loadProject(e.target.files[0])} />
        </div>
      </header>
      <main className="main">
        {view === 'input' && <InputView store={store} go={setView} />}
        {view === 'story' && <StoryView store={store} go={setView} />}
        {view === 'style' && <StyleView store={store} go={setView} />}
        {view === 'layout' && <LayoutView store={store} go={setView} />}
        {view === 'canvas' && <CanvasView store={store} />}
      </main>
    </div>
  );
}

export type Store = ReturnType<typeof useProject>;
