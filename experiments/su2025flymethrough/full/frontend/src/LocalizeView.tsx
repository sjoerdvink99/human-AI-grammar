// Process 4 (Confirm and localize facilities): propagation (model_1), depth (model_2),
// depth-guided ray casting and boxes (tool_3).
import { useEffect, useRef, useState } from "react";
import { Annotation, api, frameUrl, Project, typeColor } from "./api";
import FrameCanvas from "./FrameCanvas";

type Props = { project: Project; onChange: (p?: Project) => void; aspect: number; goReview: () => void };

export default function LocalizeView({ project, onChange, aspect, goReview }: Props) {
  const [error, setError] = useState<string | null>(null);
  const confirmed = project.annotations.filter((a) => a.confirmed);
  const job = project.job?.kind === "localize" ? project.job : null;
  const running = !!project.job?.running;

  const start = async () => {
    setError(null);
    try {
      onChange(await api.localize(project.id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="localize">
      <section className="panel">
        <h3>Confirmed facilities <span className="muted">({confirmed.length} of {project.annotations.length} annotations)</span></h3>
        {confirmed.length === 0 && <p className="muted">Confirm masks in the Annotate tab first.</p>}
        <div className="row">
          <button className="primary" disabled={running || confirmed.length === 0 || !project.reconstruction} onClick={start}>
            Localize confirmed facilities
          </button>
          {project.bounding_boxes.length > 0 && !running && <button onClick={goReview}>Review map →</button>}
        </div>
        {job && (
          <div className={`job ${job.error ? "failed" : ""}`}>
            {job.running && <span className="spinner" />}
            <span>{job.error ? `Failed: ${job.error}` : job.message}</span>
            <progress value={job.progress} max={1} />
          </div>
        )}
        {error && <div className="error">{error}</div>}
        <p className="muted small">
          model_1 carries each confirmed mask through consecutive frames until the object leaves view; model_2
          estimates depth for those frames; tool_3 casts rays through the masked pixels into the mesh (keeping hits
          that agree with the depth), and clusters the hits into an oriented box.
        </p>
      </section>
      {confirmed.map((a) => (
        <Track key={a.id} a={a} project={project} aspect={aspect} />
      ))}
    </div>
  );
}

function Track({ a, project, aspect }: { a: Annotation; project: Project; aspect: number }) {
  const box = project.bounding_boxes.find((b) => b.annotation_id === a.id);
  const views = [{ frame: a.frame, polygon: a.mask, source: true }, ...a.propagated.map((p) => ({ ...p, source: false }))];
  const color = typeColor(a.object_type);
  const m = project.metric_scale ?? 1;
  return (
    <section className="panel">
      <h3>
        <span className="swatch" style={{ background: color }} /> {a.object_type}
        {a.description && <span className="muted"> — {a.description}</span>}
      </h3>
      <p className="muted small">
        {a.propagated.length ? `propagated to ${a.propagated.length} following frame(s)` : "not propagated yet"}
        {box && ` · box ${box.size.map((s) => (s * m).toFixed(2)).join(" × ")} m (≈) from ${box.num_points} intersection points, ${(box.mesh_hit_ratio * 100).toFixed(0)}% of rays hit the mesh within the depth window`}
      </p>
      <div className="track">
        {views.map((v) => (
          <div key={v.frame} className="track-item">
            <FrameCanvas src={frameUrl(project.id, project.video_frames[v.frame])} aspect={aspect}
              overlays={[{ poly: v.polygon, color }]} />
            <div className="track-cap">{v.source ? "confirmed" : "propagated"} · frame {v.frame}</div>
            {box?.frames_used.includes(v.frame) && <DepthThumb pid={project.id} frame={v.frame} aspect={aspect} trigger={box.id} />}
          </div>
        ))}
      </div>
    </section>
  );
}

function DepthThumb({ pid, frame, aspect, trigger }: { pid: string; frame: number; aspect: number; trigger?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [has, setHas] = useState(false);
  useEffect(() => {
    let live = true;
    api.depth(pid, frame).then((g) => {
      if (!live || !ref.current) return;
      const c = ref.current;
      const h = g.length, w = g[0].length;
      c.width = w;
      c.height = h;
      const flat = g.flat();
      const lo = Math.min(...flat), hi = Math.max(...flat);
      const ctx = c.getContext("2d")!;
      const img = ctx.createImageData(w, h);
      flat.forEach((d, i) => {
        const t = (d - lo) / Math.max(hi - lo, 1e-6); // near = warm, far = cool
        img.data[i * 4] = 255 * (1 - t);
        img.data[i * 4 + 1] = 120 + 80 * Math.sin(Math.PI * t);
        img.data[i * 4 + 2] = 255 * t;
        img.data[i * 4 + 3] = 255;
      });
      ctx.putImageData(img, 0, 0);
      setHas(true);
    }).catch(() => setHas(false));
    return () => { live = false; };
  }, [pid, frame, trigger]);
  return (
    <div className="depth" style={{ display: has ? "block" : "none" }} title="model_2 depth estimate (warm = near)">
      <canvas ref={ref} style={{ aspectRatio: String(aspect) }} />
      <div className="track-cap">depth</div>
    </div>
  );
}
