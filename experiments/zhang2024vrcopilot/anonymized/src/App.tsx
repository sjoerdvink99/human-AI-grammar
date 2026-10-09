import { useAppState, type Mode } from './state.ts';
import { RectCanvas } from './components/RectCanvas.tsx';
import { ShapeSvg } from './components/ShapeSvg.tsx';
import { ArrangePanel, LABEL_COLORS, LayoutPanel, Library, ObjectPanel, ScenePanel } from './components/Panels.tsx';
import { placeVisualAt } from './tools.ts';

const MODES: { id: Mode; label: string }[] = [
  { id: 'object', label: 'Add object' },
  { id: 'scene', label: 'Generate scene' },
  { id: 'layout', label: 'Layout' },
  { id: 'arrange', label: 'Arrange' },
];

export default function App() {
  const app = useAppState();
  const view = app.mode === 'layout' ? app.view : 'scene';
  const tool = app.mode === 'arrange' || app.mode === 'scene' || (app.mode === 'layout' && view === 'scene') ? 'select' : app.tool;

  const switchMode = (m: Mode) => {
    app.setMode(m);
    app.setRegion(null); app.setLayoutRegion(null);
    app.setTool(m === 'object' ? 'region' : 'select');
    if (m === 'layout') app.setView(app.layout.length ? 'layout' : 'scene');
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">voice scene builder</span></h1>
        <nav>
          {MODES.map((m) => <button key={m.id} className={app.mode === m.id ? 'active' : ''} onClick={() => switchMode(m.id)}>{m.label}</button>)}
        </nav>
        <div className="spacer" />
        <button onClick={() => { if (confirm('Clear the scene?')) { app.setPrevScene(app.scene); app.setScene([]); app.setSelected([]); } }}>Clear scene</button>
      </header>
      <main>
        <div className="left">
          {app.mode === 'object' && <ObjectPanel app={app} />}
          {app.mode === 'scene' && <ScenePanel app={app} />}
          {app.mode === 'layout' && <LayoutPanel app={app} />}
          {app.mode === 'arrange' && <ArrangePanel app={app} />}
        </div>
        <div className="center">
          {view === 'scene' ? (
            <RectCanvas
              items={app.scene}
              renderItem={(o) => <ShapeSvg shapes={o.shapes} x={o.x} y={o.y} width={o.w} height={o.h} />}
              selectedIds={app.selected}
              onSelect={app.setSelected}
              onChange={app.setScene}
              onDelete={(ids) => { app.setScene((s) => s.filter((o) => !ids.includes(o.id))); app.setSelected([]); }}
              tool={tool}
              region={app.mode === 'object' ? app.region : null}
              onRegion={app.setRegion}
              onDropData={(dt, at) => {
                const v = app.library.find((x) => x.id === dt.getData('text/visual-id'));
                if (v) app.setScene((s) => placeVisualAt(s, v, at.x, at.y)); // P2 human compose
              }}
              background="#fbfaf7"
              emptyHint={app.mode === 'object' ? 'Drag to mark a region, then speak what goes there' : 'Empty scene'}
              busy={app.busy}
            />
          ) : (
            <RectCanvas
              items={app.layout}
              renderItem={(r, sel) => (
                <g>
                  <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={LABEL_COLORS[r.label]} fillOpacity={0.75} stroke="#334155" strokeOpacity={sel ? 0.9 : 0.4} />
                  <text x={r.x + 6} y={r.y + 18} className="region-label">{r.label}</text>
                  {r.description && r.h > 40 && <text x={r.x + 6} y={r.y + 34} className="region-desc">{r.description.slice(0, Math.max(8, r.w / 7))}</text>}
                </g>
              )}
              selectedIds={app.layoutSelected}
              onSelect={app.setLayoutSelected}
              onChange={app.setLayout}
              onDelete={(ids) => { app.setLayout((l) => l.filter((r) => !ids.includes(r.id))); app.setLayoutSelected([]); }}
              tool={tool}
              region={app.layoutRegion}
              onRegion={app.setLayoutRegion}
              background="#ffffff"
              emptyHint="Speak a layout, or draw a region and describe it"
              busy={app.busy}
            />
          )}
          <div className="status muted small">
            {view === 'scene' ? `${app.scene.length} objects · ${app.selected.length} selected` : `${app.layout.length} regions`} · Esc clears selection · Delete removes
          </div>
        </div>
        <Library app={app} />
      </main>
    </div>
  );
}
