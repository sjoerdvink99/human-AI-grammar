import { useState } from 'react';
import type { StepProps } from '../App';
import { api } from '../api';
import PlanView from './PlanView';

/** Process 1: (r1 floor plan) -> [tool_1 translate] -> r1 + (r2 plan image) */
export default function Process1Plan({ project, setProject, goTo }: StepProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (plan?: unknown) => {
    if (project.r3.length && !confirm('Loading a new plan discards placed clips. Continue?')) return;
    setBusy(true);
    setError(null);
    try {
      setProject(await api('p1/translate', { plan }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      await load(JSON.parse(await f.text()));
    } catch (e) {
      setError(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  return (
    <section className="split">
      <div className="panel">
        <h2>1 · Floor plan</h2>
        <p className="hint">Start from a floor plan. It is rendered into the image you will place audio clips on.</p>
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => load(undefined)}>Use sample museum</button>
          <label className="button">
            Upload plan JSON
            <input type="file" accept="application/json,.json" hidden onChange={(e) => upload(e.target.files?.[0])} />
          </label>
        </div>
        <details>
          <summary>Plan JSON format</summary>
          <pre className="code small">{`{
  "name": "My building", "width": 1000, "height": 600,
  "rooms": [{ "id": "lobby", "name": "Lobby",
              "polygon": [[0,0],[400,0],[400,300],[0,300]] }],
  "doors": [{ "id": "d1", "x": 400, "y": 150, "rooms": ["lobby", "hall"] }]
}`}</pre>
          <p className="hint">Rooms must be convex polygons; split L-shaped rooms into several rooms joined by a door.</p>
        </details>
        {error && <p className="error">{error}</p>}
        {project.r1 && (
          <>
            <h3>{project.r1.name}</h3>
            <p>{project.r1.rooms.length} rooms · {project.r1.doors.length} doors · {project.r1.width}×{project.r1.height} units</p>
            <button className="primary" onClick={() => goTo(2)}>Next: place clips →</button>
          </>
        )}
      </div>
      <div className="stage">
        {project.r1 && project.r2 ? <PlanView plan={project.r1} image={project.r2} /> : <div className="empty">No plan loaded yet.</div>}
      </div>
    </section>
  );
}
