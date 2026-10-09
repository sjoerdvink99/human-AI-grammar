import { api, sceneUrl } from "../api";
import CropGrid from "../components/CropGrid";
import type { ViewProps } from "../App";

/** Process 1: r1 → [model_1 extract] → r2 → [model_2 assign] → r3 → [tool_2 select] → r4 → [model_2 translate] → r5 */
export default function IngestView({ state, run, busy, go }: ViewProps) {
  const usable = new Set(state.r4Ids);
  const pending = state.scenes.filter((s) => !s.extracted).length;
  return (
    <section>
      <h2>Ingest images</h2>
      <p className="muted">
        Add scene images (r1). <b>model_1</b> extracts object crops (r2), <b>model_2</b> assigns each a category (r3); crops
        labelled <i>unusable</i> are filtered out (r4) and the rest are embedded into model_2's descriptor space (r5).
      </p>
      <div className="row">
        <label className="button">
          Upload images
          <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && run(() => api.upload(e.target.files!))} />
        </label>
        <button onClick={() => run(() => api.post("/api/samples", { n: 16 }))} disabled={busy}>
          Add 16 sample scenes
        </button>
        <button className="primary" disabled={busy || pending === 0} onClick={() => run(() => api.post("/api/ingest"))}>
          Process {pending} new image{pending === 1 ? "" : "s"}
        </button>
        {state.r4Ids.length > 0 && (
          <button className="ghost" onClick={() => go("discover")}>Next: discover a concept →</button>
        )}
      </div>

      <h3>Scenes (r1) · {state.scenes.length}</h3>
      <div className="scenes">
        {state.scenes.map((s) => (
          <img key={s.id} src={sceneUrl(s)} className={s.extracted ? "" : "pending"} title={s.extracted ? "extracted" : "not processed yet"} />
        ))}
        {!state.scenes.length && <p className="muted">No images yet.</p>}
      </div>

      <h3>
        Crops (r2) · {state.crops.length} — usable (r4): {state.r4Ids.length}
      </h3>
      <CropGrid
        crops={state.crops}
        dim={(c) => !!c.category && !usable.has(c.id)}
        note={(c) => (
          <>
            <span className={`badge cat-${c.category ?? "none"}`}>{c.category ?? "…"}</span>
            {c.embedding ? " ●" : ""}
          </>
        )}
        empty="Process images to extract crops."
      />
      <p className="muted small">Badge = category (r3). ● = embedded (r5). Faded = filtered out of r4.</p>
    </section>
  );
}
