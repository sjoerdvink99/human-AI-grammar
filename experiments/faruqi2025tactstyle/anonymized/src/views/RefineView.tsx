/**
 * Process 3 — regional refinement loop:
 * r7+r4 -[tool_3 decompose]-> r15* -[human select]-> r16 -[human specify]-> r17+r18 -[tool_3 modify]-> r19
 *  -[model generate]~-> r20 -[tool_1 modify]-> r7 (back to the start: loop)
 */
import { useEffect, useMemo, useState } from 'react';
import { apiGenerate } from '../api';
import { ControlsPanel, Rep, Spinner, Step } from '../components/common';
import { SketchCanvas } from '../components/SketchCanvas';
import { type Heightmap, imageToHeightmap, svgToDataUrl } from '../lib/heightmap';
import { conditioningPreview, reliefCanvas, tool1Render } from '../lib/render';
import { type Region, regionFrame, tool1PasteRegion, tool3CropRegion, tool3Decompose } from '../lib/tools';
import { type AppState, DEFAULT_CONTROLS, type SetState } from '../state';
import type { Controls, Stroke } from '../shared';

export function RefineView({ state, set }: { state: AppState; set: SetState }) {
  const r7 = state.workingTerrain;
  const r15 = state.regions;
  const [selected, setSelected] = useState<Region | null>(null); // r16
  const [sketch, setSketch] = useState<Stroke[]>([]); // r17
  const [controls, setControls] = useState<Controls>({ ...DEFAULT_CONTROLS, strength: 1 }); // r18
  const [lastPatch, setLastPatch] = useState<{ svg: string; region: number } | null>(null); // last r20
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // [tool_3 decompose] r7 -> r15*: runs when a working terrain exists and has not been decomposed
  useEffect(() => {
    if (r7 && r15.length === 0) set({ regions: tool3Decompose(r7) });
  }, [r7, r15.length, set]);

  const overview = useMemo(() => (r7 ? tool1Render(r7, r15, 512) : undefined), [r7, r15]);
  const frame = useMemo(() => (r7 && selected ? regionFrame(r7, selected) : null), [r7, selected]);
  const frameImg = useMemo(() => (r7 && frame ? reliefCanvas(r7, frame).toDataURL() : undefined), [r7, frame]);
  // r19 = tool_3 modify(r7, r16, r17, r18)
  const crop = useMemo(() => (r7 && selected ? tool3CropRegion(r7, selected, sketch) : null), [r7, selected, sketch]);
  const r19img = useMemo(() => (r7 && crop ? conditioningPreview(r7, crop.frame, sketch) : undefined), [r7, crop, sketch]);

  function pick(e: React.MouseEvent<HTMLDivElement>) {
    if (!r7) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * r7.w;
    const y = ((e.clientY - rect.top) / rect.height) * r7.h;
    const r = r15.find((g) => x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) ?? null;
    if (r?.id !== selected?.id) setSketch([]);
    setSelected(r); // [human select]
  }

  async function generate() {
    if (!r7 || !selected || !crop || !state.weights) return;
    setBusy(true);
    setError(null);
    try {
      // [model generate]~ r19 (+r17 strokes) + r18 + r4 -> r20
      const res = await apiGenerate({ mode: 'region', conditioning: crop.payload, controls, weights: state.weights });
      const r20: Heightmap = await imageToHeightmap(svgToDataUrl(res.svg), crop.frame.w, crop.frame.h);
      // [tool_1 modify] -> r7 (new round; previous r7 kept in history)
      const next = tool1PasteRegion(r7, crop.frame, selected, r20, controls);
      set((s) => ({ workingTerrain: next, workingHistory: s.workingTerrain ? [...s.workingHistory, s.workingTerrain] : s.workingHistory }));
      setLastPatch({ svg: res.svg, region: selected.id });
      // back to state r7 + r15* + r4: clear the selection and sketch for the next round
      setSelected(null);
      setSketch([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function undo() {
    set((s) => {
      if (!s.workingHistory.length) return {};
      const prev = s.workingHistory[s.workingHistory.length - 1];
      return { workingTerrain: prev, workingHistory: s.workingHistory.slice(0, -1) };
    });
  }

  if (!r7) return <div className="view"><div className="empty big">Create a working terrain (r7) in Generate first.</div></div>;

  const k = 100 / r7.w;
  return (
    <div className="view">
      <div className="row">
        <Rep
          id="r7 + r15*"
          title="Working terrain & regions"
          actions={<button onClick={undo} disabled={!state.workingHistory.length}>Undo round ({state.workingHistory.length})</button>}
        >
          <Step actor="tool_3" op="decompose" />
          <div className="picker" onClick={pick}>
            <img src={overview} alt="r7" />
            {selected && (
              <div
                className="sel"
                style={{ left: `${selected.x * k}%`, top: `${selected.y * k}%`, width: `${selected.w * k}%`, height: `${selected.h * k}%` }}
              />
            )}
          </div>
          <div className="muted small">[human select] Click a region to refine it.</div>
        </Rep>
        <div className="col">
          <Rep id="r16" title="Selected region">
            {selected ? <div>Region #{selected.id} · x {selected.x}–{selected.x + selected.w}, y {selected.y}–{selected.y + selected.h}</div> : <div className="empty">None</div>}
          </Rep>
          <Step actor="human" op="specify" />
          <Rep id="r17" title="Region sketch (with context margin)">
            <SketchCanvas background={frameImg} strokes={sketch} onChange={setSketch} size={300} disabled={!selected} />
          </Rep>
          <Rep id="r18" title="Region controls">
            <ControlsPanel value={controls} onChange={setControls} disabled={!selected} />
          </Rep>
        </div>
        <div className="col">
          <Step actor="tool_3" op="modify" />
          <Rep id="r19" title="Region conditioning">
            {r19img ? <img className="thumb" src={r19img} alt="r19" /> : <div className="empty">—</div>}
          </Rep>
          <Step actor="model" op="generate" generative>
            <button className="primary" disabled={!selected || !state.weights || busy} onClick={generate}>
              Generate region
            </button>
            {!state.weights && <span className="muted">Train first.</span>}
            {busy && <Spinner label="Generating region…" />}
            {error && <span className="error">{error}</span>}
          </Step>
          <Step actor="tool_1" op="modify" />
          <Rep id="r20" title={lastPatch ? `Last generated patch (region #${lastPatch.region}) — merged into r7` : 'Generated patch'}>
            {lastPatch ? <img className="thumb" src={svgToDataUrl(lastPatch.svg)} alt="r20" /> : <div className="empty">—</div>}
          </Rep>
        </div>
      </div>
      {state.workingHistory.length > 0 && (
        <Rep id="r7 rounds" title="Earlier rounds (click to revert)">
          <div className="gallery">
            {state.workingHistory.map((h, i) => (
              <HistoryThumb key={i} hm={h} label={`#${i}`} onClick={() => set((s) => ({ workingTerrain: h, workingHistory: [...s.workingHistory.slice(0, i), ...s.workingHistory.slice(i + 1), ...(s.workingTerrain ? [s.workingTerrain] : [])] }))} />
            ))}
          </div>
        </Rep>
      )}
    </div>
  );
}

function HistoryThumb({ hm, label, onClick }: { hm: Heightmap; label: string; onClick: () => void }) {
  const src = useMemo(() => reliefCanvas(hm).toDataURL(), [hm]);
  return (
    <figure className="clickable" onClick={onClick}>
      <img src={src} alt={label} />
      <figcaption>{label}</figcaption>
    </figure>
  );
}
