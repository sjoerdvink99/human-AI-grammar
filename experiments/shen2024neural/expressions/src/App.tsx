import { useState } from 'react';
import { ImageStudio } from './components/ImageStudio';
import { ScenePanel } from './components/ScenePanel';
import { SketchPad } from './components/SketchPad';
import { Toasts, toast } from './components/ui';
import { getState, resetAll, setState, useStore } from './state/store';

export function App() {
  const busy = useStore((s) => s.busy);
  const trace = useStore((s) => s.trace);
  const [showTrace, setShowTrace] = useState(false);

  const exportProject = () => {
    const { trace: _t, busy: _b, pickMode: _p, ...rest } = getState();
    const url = URL.createObjectURL(new Blob([JSON.stringify(rest)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'system-x-project.json'; a.click();
  };
  const importProject = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json';
    input.onchange = async () => {
      try {
        const data = JSON.parse(await input.files![0].text());
        if (!Array.isArray(data.sceneHistory)) throw new Error('not a System X project');
        setState(() => ({ ...data, pickMode: false }));
        toast('Project imported');
      } catch (e: any) { toast(e.message, 'error'); }
    };
    input.click();
  };

  return (
    <div className="app">
      <header className="top">
        <h1>System X <span className="muted">sketch-to-scene studio</span></h1>
        <div className="row small">
          {busy > 0 && <span className="working"><span className="spinner" />{busy} model step{busy > 1 ? 's' : ''} running</span>}
          <button onClick={() => setShowTrace((v) => !v)}>Process trace ({trace.length})</button>
          <button onClick={exportProject}>Export</button>
          <button onClick={importProject}>Import</button>
          <button onClick={() => { if (confirm('Clear the whole project?')) resetAll(); }}>New</button>
        </div>
      </header>
      <main className="cols">
        <SketchPad />
        <ScenePanel />
        <ImageStudio />
      </main>
      {showTrace && (
        <aside className="trace">
          <h3>Process trace <span className="muted">every transformation executed, newest first</span></h3>
          <ol>
            {trace.map((t) => (
              <li key={t.id} className={t.status}>
                <span className="muted">{new Date(t.time).toLocaleTimeString()}</span> <b>{t.process}</b> <code>{t.step}</code>
                {t.status === 'running' && <span className="spinner" />}
                {t.detail && <span className="err"> — {t.detail}</span>}
              </li>
            ))}
          </ol>
        </aside>
      )}
      <Toasts />
    </div>
  );
}
