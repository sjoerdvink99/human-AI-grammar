import { useRef, useState } from 'react';
import { useAppState } from './state.ts';
import { CameraPanel, type CameraHandle } from './components/CameraPanel.tsx';
import { AuthorAssisted } from './components/AuthorAssisted.tsx';
import { AuthorManual } from './components/AuthorManual.tsx';
import { PlayMode } from './components/PlayMode.tsx';
import { LibraryBuilder } from './components/LibraryBuilder.tsx';

type Mode = 'assisted' | 'manual' | 'play' | 'library';
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'assisted', label: 'Author · assisted', hint: 'Process 1: the model classifies each surface and proxies are recommended for it' },
  { id: 'manual', label: 'Author · manual', hint: 'Process 2: pick any proxy and place it on a surface' },
  { id: 'play', label: 'Play', hint: 'Process 3: play the mixed-reality scene' },
  { id: 'library', label: 'Library builder', hint: 'Process 4: compose a themed proxy library' },
];

export function App() {
  const app = useAppState();
  const [mode, setMode] = useState<Mode>('assisted');
  const camera = useRef<CameraHandle>(null);

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">· mixed-reality proxy studio</span></h1>
        <nav>
          {MODES.map((m) => (
            <button key={m.id} className={mode === m.id ? 'tab on' : 'tab'} title={m.hint} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </nav>
      </header>
      <p className="mode-hint muted small">{MODES.find((m) => m.id === mode)!.hint}</p>
      <main className={mode === 'library' ? 'full' : 'with-camera'}>
        {/* The camera panel stays mounted so a live webcam survives tab switches. */}
        <div className="camera-col" style={{ display: mode === 'library' ? 'none' : undefined }}>
          <CameraPanel ref={camera} feed={app.cameraFeed} onFeed={app.setCameraFeed} />
          <section className="panel">
            <h3>Proxy library</h3>
            <select value={app.activeLibraryId} onChange={(e) => app.setActiveLibraryId(e.target.value)}>
              <option value="default">Default fantasy library</option>
              {app.customLibraries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <p className="muted small">{app.proxyLibrary.length} proxies</p>
          </section>
        </div>
        <div className="mode-col">
          {mode === 'assisted' && <AuthorAssisted app={app} />}
          {mode === 'manual' && <AuthorManual app={app} />}
          {mode === 'play' && <PlayMode app={app} camera={camera} />}
          {mode === 'library' && <LibraryBuilder app={app} />}
        </div>
      </main>
    </div>
  );
}
