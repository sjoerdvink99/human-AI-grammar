// Process 1 (Reconstruct indoor space): upload drone_video -> tool_1 frames -> tool_2 poses + mesh.
import { useState } from "react";
import { api, MeshData, Project } from "./api";
import MapView from "./MapView";

type Props = { project: Project | null; mesh: MeshData | null; onCreated: (p: Project) => void };

export default function ReconstructView({ project, mesh, onCreated }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (fn: () => Promise<Project>) => {
    setBusy(true);
    setError(null);
    try {
      onCreated(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const job = project?.job?.kind === "reconstruct" ? project.job : null;
  const rec = project?.reconstruction;

  return (
    <div className="reconstruct">
      <section className="panel">
        <h3>New indoor space</h3>
        <p className="muted small">Upload RGB footage recorded while flying a drone slowly through the space. Frames are sampled at 2 FPS and passed to photogrammetry.</p>
        <div className="row">
          <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <input className="text" placeholder="name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="primary" disabled={!file || busy} onClick={() => go(() => api.upload(file!, name))}>
            {busy ? "Uploading…" : "Upload & reconstruct"}
          </button>
          <span className="muted">or</span>
          <button disabled={busy} onClick={() => go(api.sample)}>Use synthetic test flight</button>
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      {project && (
        <section className="panel">
          <h3>{project.name}</h3>
          {job && (
            <div className={`job ${job.error ? "failed" : ""}`}>
              {job.running && <span className="spinner" />}
              <span>{job.error ? `Failed: ${job.error}` : job.message}</span>
              <progress value={job.progress} max={1} />
            </div>
          )}
          <div className="recon-grid">
            {project.drone_video && (
              <div>
                <video src={`/api/projects/${project.id}/video`} controls muted />
                <p className="muted small">
                  {project.video_frames.length} frames sampled
                  {rec && ` · ${rec.registered}/${rec.total_frames} camera poses estimated · ${rec.points} 3D points · ${rec.mesh_faces} mesh triangles`}
                </p>
              </div>
            )}
            <MapView mesh={mesh} poses={project.camera_poses} boxes={[]} height={360} />
          </div>
        </section>
      )}
    </div>
  );
}
