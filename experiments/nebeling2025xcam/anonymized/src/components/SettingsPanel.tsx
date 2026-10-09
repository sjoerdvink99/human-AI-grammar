import { useEffect, useState } from 'react';
import type { ViewSettingsInstruction, ViewSpec } from '../design/types';
import { COLORMAPS } from '../design/types';

/** P1 — [human specify] r3 (instruction record) via a settings form. */
export function SettingsPanel({ spec, onApply }: { spec: ViewSpec; onApply: (r3: ViewSettingsInstruction) => void }) {
  const fromSpec = (s: ViewSpec): ViewSettingsInstruction => ({
    zoom: Math.round(s.zoom * 100) / 100,
    colormap: s.colormap,
    hillshade: s.hillshade,
    contours: s.contours,
    showSites: s.showSites,
    exaggeration: s.exaggeration,
  });
  const [r3, setR3] = useState<ViewSettingsInstruction>(fromSpec(spec));
  const [dirty, setDirty] = useState(false);
  // Keep the form in sync with r2 while the user is not editing it.
  useEffect(() => {
    if (!dirty) setR3(fromSpec(spec));
  }, [spec, dirty]);

  const set = <K extends keyof ViewSettingsInstruction>(k: K, v: ViewSettingsInstruction[K]) => {
    setR3((p) => ({ ...p, [k]: v }));
    setDirty(true);
  };

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(r3);
        setDirty(false);
      }}
    >
      <label>
        Zoom <span className="muted">{r3.zoom.toFixed(2)}×</span>
        <input type="range" min={0.5} max={16} step={0.05} value={r3.zoom} onChange={(e) => set('zoom', parseFloat(e.target.value))} />
      </label>
      <label>
        Colour map
        <select value={r3.colormap} onChange={(e) => set('colormap', e.target.value as ViewSettingsInstruction['colormap'])}>
          {COLORMAPS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Relief exaggeration <span className="muted">{r3.exaggeration.toFixed(1)}</span>
        <input type="range" min={0.5} max={8} step={0.5} value={r3.exaggeration} onChange={(e) => set('exaggeration', parseFloat(e.target.value))} />
      </label>
      <div className="checks">
        <label><input type="checkbox" checked={r3.hillshade} onChange={(e) => set('hillshade', e.target.checked)} /> Hillshade</label>
        <label><input type="checkbox" checked={r3.contours} onChange={(e) => set('contours', e.target.checked)} /> Contours</label>
        <label><input type="checkbox" checked={r3.showSites} onChange={(e) => set('showSites', e.target.checked)} /> Sites</label>
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={!dirty}>Apply</button>
        {dirty && (
          <button type="button" onClick={() => setDirty(false)}>Discard</button>
        )}
      </div>
    </form>
  );
}
