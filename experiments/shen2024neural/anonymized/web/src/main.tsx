import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { StudioProvider } from './store';
import { Inspector } from './Inspector';
import { SceneView } from './SceneView';
import { ImageStudio } from './ImageStudio';
import { ViewPanel } from './panels/ViewPanel';
import { ObjectPanel } from './panels/ObjectPanel';
import { SketchPanel } from './panels/SketchPanel';
import { LabelPanel } from './panels/LabelPanel';
import { TextObjectPanel } from './panels/TextObjectPanel';
import { AnimatePanel } from './panels/AnimatePanel';

const TABS = [
  { key: 'view', label: 'View → image', comp: ViewPanel, procs: 'P3 · P7' },
  { key: 'object', label: 'Object → image', comp: ObjectPanel, procs: 'P4 · P6' },
  { key: 'sketch', label: 'Sketch → image', comp: SketchPanel, procs: 'P5' },
  { key: 'labels', label: 'Labels → image', comp: LabelPanel, procs: 'P16' },
  { key: 'textobj', label: 'Text → object', comp: TextObjectPanel, procs: 'P18' },
  { key: 'animate', label: 'Animate', comp: AnimatePanel, procs: 'P19' },
] as const;

function App() {
  const [tab, setTab] = useState<string>('view');
  return (
    <StudioProvider>
      <div className="app">
        <header className="top">
          <h1>Scene Studio</h1>
          <span className="muted">block out a 3D scene · generate images from it · project them back</span>
        </header>
        <Inspector />
        <main className="center">
          <SceneView />
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
                {t.label} <small>{t.procs}</small>
              </button>
            ))}
          </nav>
          {TABS.map((t) => (
            // keep panels mounted so their results survive tab switches
            <div key={t.key} hidden={tab !== t.key}>
              <t.comp />
            </div>
          ))}
        </main>
        <ImageStudio />
      </div>
    </StudioProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
