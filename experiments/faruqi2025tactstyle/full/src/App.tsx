import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { DEFAULT_WEIGHTS, VaeWeights } from './lib/decoder';
import { SAMPLE_MESHES, loadMeshFile } from './lib/io';
import { Mesh, normalizeMesh, subdivideMesh, triangleCount, vertexCount } from './lib/mesh';
import { TrainPanel } from './components/TrainPanel';
import { StylizePanel, StylizeResult } from './components/StylizePanel';
import { SegmentPanel } from './components/SegmentPanel';

type Mode = 'train' | 'stylize' | 'segments';

export default function App() {
  const [mode, setMode] = useState<Mode>('stylize');
  const [weights, setWeights] = useState<VaeWeights>(DEFAULT_WEIGHTS); // vae_weights
  const [name, setName] = useState('model');
  const [mesh, setMesh] = useState<Mesh | null>(null); // mesh
  const [normalized, setNormalized] = useState<Mesh | null>(null); // normalized_mesh
  const [prepared, setPrepared] = useState<Mesh | null>(null); // prepared_mesh
  const [result, setResult] = useState<StylizeResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getWeights().then(setWeights).catch((e) => setError(`Backend unavailable: ${e.message}`));
  }, []);

  async function load(m: Mesh, n: string) {
    setError(null);
    setResult(null);
    setMesh(m);
    setName(n);
    setBusy('Normalizing…');
    await new Promise((r) => setTimeout(r, 15));
    const norm = normalizeMesh(m); // [tool_1 modify]
    setNormalized(norm);
    setBusy('Subdividing…');
    await new Promise((r) => setTimeout(r, 15));
    const prep = subdivideMesh(norm); // [tool_2 expand]
    setPrepared(prep);
    setBusy(null);
  }

  return (
    <div className="app">
      <header>
        <h1>System X <span>tactile texture stylizer</span></h1>
        <nav className="tabs">
          <button className={mode === 'train' ? 'active' : ''} onClick={() => setMode('train')}>Train</button>
          <button className={mode === 'stylize' ? 'active' : ''} onClick={() => setMode('stylize')}>Stylize model</button>
          <button className={mode === 'segments' ? 'active' : ''} onClick={() => setMode('segments')}>Stylize segments</button>
        </nav>
        <div className="loader">
          <select value="" onChange={(e) => e.target.value && load(SAMPLE_MESHES[e.target.value](), e.target.value.toLowerCase().replace(/\s+/g, '-'))}>
            <option value="">Sample model…</option>
            {Object.keys(SAMPLE_MESHES).map((k) => <option key={k}>{k}</option>)}
          </select>
          <button onClick={() => fileIn.current?.click()}>Load mesh (STL/OBJ/PLY)</button>
          <input ref={fileIn} type="file" accept=".stl,.obj,.ply" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try { await load(await loadMeshFile(f), f.name.replace(/\.[^.]+$/, '')); } catch (err: any) { setError(err.message); setBusy(null); }
          }} />
        </div>
        <div className="meta">
          {busy && <span className="spinner" />}
          {busy ?? (mesh && prepared ? `${name}: ${vertexCount(mesh).toLocaleString()} → ${vertexCount(prepared).toLocaleString()} vertices (${triangleCount(prepared).toLocaleString()} tris)` : 'no model loaded')}
          <span className={`badge ${weights.source}`}>{weights.source === 'trained' ? 'fine-tuned weights' : 'default weights'}</span>
        </div>
      </header>
      {error && <div className="banner error" onClick={() => setError(null)}>{error}</div>}
      <div className="body">
        <div className="mode single" hidden={mode !== 'train'}>
          <TrainPanel weights={weights} onWeights={setWeights} />
        </div>
        <div className="slot" hidden={mode !== 'stylize'}>
          <StylizePanel original={normalized} prepared={prepared} weights={weights} result={result} onResult={setResult} baseName={name} />
        </div>
        <div className="slot" hidden={mode !== 'segments'}>
          <SegmentPanel prepared={prepared} weights={weights} baseName={name} />
        </div>
      </div>
    </div>
  );
}
