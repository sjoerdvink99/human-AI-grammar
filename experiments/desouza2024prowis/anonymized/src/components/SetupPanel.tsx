// Process 1 (and the modify step of process 4): r1 terrain, r2 params, r3* regions → run.
import { useState } from 'react';
import { GRID, type SimParams } from '../../shared/types.ts';
import { generateTerrain } from '../../shared/terrain.ts';
import { useStore } from '../store.ts';
import { imageToHeights } from '../tools/tool1.ts';
import { MapCanvas, type DrawMode } from './MapCanvas.tsx';
import { WorkflowView } from './WorkflowView.tsx';

const FIELDS: { key: keyof SimParams; label: string; step: number; min: number; max?: number; help: string }[] = [
  { key: 'inflowRate', label: 'Source inflow', step: 0.01, min: 0, help: 'm of water added per source cell per step' },
  { key: 'rainRate', label: 'Rain', step: 0.0005, min: 0, help: 'm per cell per step, everywhere' },
  { key: 'infiltration', label: 'Infiltration', step: 0.0005, min: 0, help: 'm lost per cell per step' },
  { key: 'flowRate', label: 'Flow rate', step: 0.01, min: 0.01, max: 0.25, help: 'share of surface difference exchanged per step' },
  { key: 'relief', label: 'Relief', step: 0.5, min: 0, help: 'terrain height range in m' },
  { key: 'barrierHeight', label: 'Barrier height', step: 0.5, min: 0, help: 'm added inside barrier regions' },
  { key: 'floodThreshold', label: 'Flood threshold', step: 0.01, min: 0, help: 'depth (m) counted as flooded' },
  { key: 'steps', label: 'Time steps', step: 10, min: 10, max: 2000, help: 'simulated steps' },
  { key: 'members', label: 'Ensemble members', step: 1, min: 1, max: 64, help: 'runs per scenario' },
  { key: 'uncertainty', label: 'Uncertainty', step: 0.05, min: 0, help: 'relative std-dev of inflow & rain per member' },
  { key: 'pacingMs', label: 'Compute pacing', step: 5, min: 0, help: 'ms per step (makes jobs observable / controllable)' },
];

export function SetupPanel() {
  const s = useStore();
  const [mode, setMode] = useState<DrawMode>('source');
  const branching = s.editor.mode === 'branch';
  const baseSpec = s.editor.mode === 'branch' ? s.tree.scenarios[s.editor.baseScenarioId]?.spec : null;
  const heights = baseSpec ? baseSpec.heights : s.terrain;
  const latest = s.tree.roots.length ? s.tree.roots[s.tree.roots.length - 1] : null;
  const shownWorkflowId = (s.focusedNode && (s.workflows[s.focusedNode] ? s.focusedNode : s.jobs[s.focusedNode]?.scenarioId)) || latest;
  const wf = shownWorkflowId ? s.workflows[shownWorkflowId] : null;

  const upload = (f: File) => {
    const img = new Image();
    img.onload = () => {
      s.set({ terrain: imageToHeights(img, GRID), terrainName: f.name });
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
  };

  return (
    <section className="panel setup">
      <h2>{branching ? `Branch from “${baseSpec?.name}”` : 'New scenario'}</h2>
      {branching ? (
        <p className="hint">Edit the parameters and regions of the selected scenario, then run the branch. It is added to the run tree when its runs finish.</p>
      ) : (
        <div className="row">
          <span className="muted">Terrain: {s.terrainName}</span>
          <label className="button small">
            Upload height map
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
          <button className="small" onClick={() => s.set({ terrain: generateTerrain(GRID, Math.floor(Math.random() * 1e6)), terrainName: 'Procedural (random)' })}>
            Random
          </button>
        </div>
      )}
      <div className="row toolbar" role="radiogroup" aria-label="Draw mode">
        {(['source', 'barrier', 'erase'] as DrawMode[]).map((m) => (
          <button key={m} className={`small ${mode === m ? 'active' : ''} mode-${m}`} onClick={() => setMode(m)}>
            {m === 'source' ? '＋ Water source' : m === 'barrier' ? '＋ Barrier' : '✕ Erase'}
          </button>
        ))}
        <button className="small" onClick={() => s.set({ regions: [] })}>
          Clear
        </button>
      </div>
      <MapCanvas
        N={GRID}
        heights={heights}
        regions={s.regions}
        mode={mode}
        onRegion={(r) => s.set({ regions: [...s.regions, r] })}
        onErase={(id) => s.set({ regions: s.regions.filter((r) => r.id !== id) })}
      />
      <p className="muted small-text">
        {s.regions.filter((r) => r.kind === 'source').length} source(s), {s.regions.filter((r) => r.kind === 'barrier').length} barrier(s). Drag on the map to draw.
      </p>
      <div className="params">
        {FIELDS.map((f) => (
          <label key={f.key} title={f.help}>
            <span>{f.label}</span>
            <input
              type="number"
              step={f.step}
              min={f.min}
              max={f.max}
              value={s.params[f.key]}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) s.setParam(f.key, Math.max(f.min, f.max != null ? Math.min(f.max, v) : v));
              }}
            />
          </label>
        ))}
      </div>
      <div className="row">
        <button className="primary" onClick={() => s.runScenario()}>
          {branching ? 'Run branch' : 'Run ensemble'}
        </button>
        {branching && <button onClick={() => s.cancelBranch()}>Cancel</button>}
      </div>
      {s.error && <p className="error">{s.error}</p>}
      {wf && (
        <div>
          <h3>Workflow — {s.tree.scenarios[wf.scenarioId]?.spec.name ?? s.pendingBranches[wf.scenarioId]?.spec.name}</h3>
          <WorkflowView workflow={wf} jobs={Object.values(s.jobs).filter((j) => j.scenarioId === wf.scenarioId)} states={s.jobStates} />
        </div>
      )}
    </section>
  );
}
