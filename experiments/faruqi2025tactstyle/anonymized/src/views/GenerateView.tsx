/**
 * Process 2 — global generation:
 * r5+r4 -[tool_1 modify]-> r6 -[tool_2 expand]-> r7 -[human specify]-> r8+r9 -[tool_3 modify]-> r10
 *  -[model generate]~-> r11 -[tool_1 modify]-> r12 -[tool_1 translate]-> r13 -[tool_1 execute]-> r14
 */
import { useMemo, useState } from 'react';
import { apiGenerate } from '../api';
import { ControlsPanel, Rep, Spinner, Step, download } from '../components/common';
import { MeshView } from '../components/MeshView';
import { SketchCanvas } from '../components/SketchCanvas';
import { type Heightmap, heightmapToGrayDataUrl, imageToHeightmap, proceduralTerrain, svgToDataUrl } from '../lib/heightmap';
import { type Mesh, meshToStl, tool1BuildMesh } from '../lib/mesh';
import { conditioningPreview, reliefCanvas, tool1Render } from '../lib/render';
import { WORK_SIZE, tool1Blend, tool1NormalizeResample, tool2Expand, tool3Condition } from '../lib/tools';
import { type AppState, DEFAULT_CONTROLS, type SetState } from '../state';
import type { Controls, Stroke } from '../shared';

export function useRelief(hm: Heightmap | null) {
  return useMemo(() => (hm ? reliefCanvas(hm).toDataURL() : undefined), [hm]);
}

export function GenerateView({ state, set }: { state: AppState; set: SetState }) {
  const [seed, setSeed] = useState(1);
  const [sketch, setSketch] = useState<Stroke[]>([]); // r8
  const [controls, setControls] = useState<Controls>(DEFAULT_CONTROLS); // r9
  const [generated, setGenerated] = useState<{ svg: string; hm: Heightmap; summary: string } | null>(null); // r11
  const [merged, setMerged] = useState<Heightmap | null>(null); // r12
  const [render, setRender] = useState<string | null>(null); // r13
  const [mesh, setMesh] = useState<Mesh | null>(null); // r14
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const r5 = state.baseTerrain, r6 = state.normalizedTerrain, r7 = state.workingTerrain;
  const r5img = useRelief(r5), r6img = useRelief(r6), r7img = useRelief(r7);

  // r10 = tool_3 modify(r7, r8, r9): recomputed whenever its inputs change
  const conditioning = useMemo(() => (r7 ? tool3Condition(r7, sketch) : null), [r7, sketch]);
  const r10img = useMemo(() => (r7 && conditioning ? conditioningPreview(r7, conditioning.frame, sketch) : undefined), [r7, conditioning, sketch]);

  function setBase(hm: Heightmap) {
    // r5 -> [tool_1 modify] -> r6 -> [tool_2 expand] -> r7
    const r6n = tool1NormalizeResample(hm);
    const r7n = tool2Expand(r6n, seed);
    set((s) => ({
      baseTerrain: hm,
      normalizedTerrain: r6n,
      workingTerrain: r7n,
      workingHistory: s.workingTerrain ? [...s.workingHistory, s.workingTerrain] : s.workingHistory,
      regions: [],
    }));
    setGenerated(null);
    setMerged(null);
    setRender(null);
    setMesh(null);
  }

  async function upload(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    const url = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(f);
    });
    setBase(await imageToHeightmap(url, WORK_SIZE, WORK_SIZE));
  }

  async function generate() {
    if (!r5 || !r7 || !conditioning || !state.weights) return;
    setBusy(true);
    setError(null);
    try {
      // [model generate]~ : r10 (+ r8 strokes inside it) + r9 + r4 -> r11
      const res = await apiGenerate({ mode: 'global', conditioning: conditioning.payload, controls, weights: state.weights });
      const r11 = await imageToHeightmap(svgToDataUrl(res.svg), WORK_SIZE, WORK_SIZE);
      setGenerated({ svg: res.svg, hm: r11, summary: res.summary });
      // [tool_1 modify] r5 + r11 + r9 -> r12
      const r12 = tool1Blend(r5, r11, controls);
      setMerged(r12);
      // [tool_1 translate] r12 -> r13
      const r13 = tool1Render(r12);
      setRender(r13);
      // [tool_1 execute] r12 + r13 -> r14
      setMesh(tool1BuildMesh(r12));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="view">
      <div className="row">
        <Rep
          id="r5"
          title="Base terrain"
          actions={
            <>
              <input className="narrow" type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} title="seed" />
              <button onClick={() => setBase(proceduralTerrain(WORK_SIZE, seed))}>Procedural</button>
              <label className="button">
                Upload heightmap
                <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files)} />
              </label>
            </>
          }
        >
          {r5img ? <img className="thumb" src={r5img} alt="r5" /> : <div className="empty">Choose a base terrain</div>}
        </Rep>
        <Step actor="tool_1" op="modify" />
        <Rep id="r6" title="Normalised (64²)">
          {r6img ? <img className="thumb pixel" src={r6img} alt="r6" /> : <div className="empty">—</div>}
        </Rep>
        <Step actor="tool_2" op="expand" />
        <Rep id="r7" title="Working terrain (128²)">
          {r7img ? <img className="thumb" src={r7img} alt="r7" /> : <div className="empty">—</div>}
        </Rep>
      </div>

      <Step actor="human" op="specify" />
      <div className="row">
        <Rep id="r8" title="Sketch">
          <SketchCanvas background={r7img} strokes={sketch} onChange={setSketch} disabled={!r7} />
        </Rep>
        <div className="col">
          <Rep id="r9" title="Controls">
            <ControlsPanel value={controls} onChange={setControls} disabled={!r7} />
          </Rep>
          <Step actor="tool_3" op="modify" />
          <Rep id="r10" title="Conditioning">
            {r10img ? <img className="thumb" src={r10img} alt="r10" /> : <div className="empty">—</div>}
            {conditioning && <div className="muted small">{conditioning.payload.grid.length}² elevation grid + {conditioning.payload.strokes.length} strokes</div>}
          </Rep>
        </div>
      </div>

      <Step actor="model" op="generate" generative>
        <button className="primary" disabled={!r7 || !state.weights || busy} onClick={generate}>
          {generated ? 'Regenerate' : 'Generate'}
        </button>
        {!state.weights && <span className="muted">Train first (r4 needed).</span>}
        {busy && <Spinner label="Generating heightmap…" />}
        {error && <span className="error">{error}</span>}
      </Step>

      <div className="row">
        <Rep id="r11" title="Generated heightmap" actions={generated && <button onClick={() => download('r11.svg', generated.svg, 'image/svg+xml')}>SVG</button>}>
          {generated ? <img className="thumb" src={svgToDataUrl(generated.svg)} alt="r11" /> : <div className="empty">—</div>}
          {generated && <div className="muted small">{generated.summary}</div>}
        </Rep>
        <Step actor="tool_1" op="modify" />
        <Rep id="r12" title="Merged terrain" actions={merged && <button onClick={() => download('r12.png', dataUrlToBlob(heightmapToGrayDataUrl(merged)), 'image/png')}>PNG</button>}>
          {merged ? <img className="thumb" src={heightmapToGrayDataUrl(merged)} alt="r12" /> : <div className="empty">—</div>}
        </Rep>
        <Step actor="tool_1" op="translate" />
        <Rep id="r13" title="Relief render">
          {render ? <img className="thumb" src={render} alt="r13" /> : <div className="empty">—</div>}
        </Rep>
      </div>
      <Step actor="tool_1" op="execute" />
      <Rep id="r14" title="3D model" actions={mesh && <button onClick={() => download('terrain.stl', meshToStl(mesh), 'model/stl')}>Download STL</button>}>
        {mesh ? <MeshView mesh={mesh} texture={render ?? undefined} /> : <div className="empty">—</div>}
      </Rep>
    </div>
  );
}

export function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(',');
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: head.slice(5).split(';')[0] });
}
