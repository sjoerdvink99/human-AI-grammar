/** Process 4 — export: r7 + r15* -[tool_1 translate]-> r21 -[tool_1 execute]-> r22 */
import { useState } from 'react';
import { Rep, Step, download } from '../components/common';
import { MeshView } from '../components/MeshView';
import { heightmapToGrayDataUrl } from '../lib/heightmap';
import { type Mesh, meshToStl, tool1BuildMesh } from '../lib/mesh';
import { tool1Render } from '../lib/render';
import type { AppState } from '../state';
import { dataUrlToBlob } from './GenerateView';

export function ExportView({ state }: { state: AppState }) {
  const r7 = state.workingTerrain;
  const [render, setRender] = useState<string | null>(null); // r21
  const [mesh, setMesh] = useState<Mesh | null>(null); // r22
  const [relief, setRelief] = useState(20);

  function run() {
    if (!r7) return;
    const r21 = tool1Render(r7, state.regions, 1024); // [tool_1 translate]
    setRender(r21);
    setMesh(tool1BuildMesh(r7, 100, relief)); // [tool_1 execute]
  }

  if (!r7) return <div className="view"><div className="empty big">Nothing to export yet — create a working terrain (r7) first.</div></div>;
  return (
    <div className="view">
      <Step actor="tool_1" op="translate">
        <label className="slider inline">
          <span>Relief (mm)</span>
          <input type="range" min={5} max={50} value={relief} onChange={(e) => setRelief(Number(e.target.value))} />
          <output>{relief}</output>
        </label>
        <button className="primary" onClick={run}>{render ? 'Re-export current r7' : 'Render & build'}</button>
      </Step>
      <div className="row">
        <Rep id="r21" title="Relief render with regions" actions={render && <button onClick={() => download('r21.png', dataUrlToBlob(render), 'image/png')}>PNG</button>}>
          {render ? <img className="thumb large" src={render} alt="r21" /> : <div className="empty">—</div>}
        </Rep>
        <div className="col grow">
          <Step actor="tool_1" op="execute" />
          <Rep
            id="r22"
            title="Printable 3D model"
            actions={
              mesh && (
                <>
                  <button onClick={() => download('terrain.stl', meshToStl(mesh), 'model/stl')}>Download STL</button>
                  <button onClick={() => download('heightmap.png', dataUrlToBlob(heightmapToGrayDataUrl(r7)), 'image/png')}>Heightmap PNG</button>
                </>
              )
            }
          >
            {mesh ? <MeshView mesh={mesh} texture={render ?? undefined} height={420} /> : <div className="empty">—</div>}
            {mesh && <div className="muted small">{mesh.indices.length / 3} triangles · 100 × 100 mm footprint</div>}
          </Rep>
        </div>
      </div>
    </div>
  );
}
