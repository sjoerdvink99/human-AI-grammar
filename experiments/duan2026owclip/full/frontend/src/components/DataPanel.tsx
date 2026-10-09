import { useEffect, useState } from "react";
import { api, AppState } from "../api";

interface Props {
  state: AppState;
  refresh: () => void;
  active: string | null;
  setActive: (n: string | null) => void;
  onError: (e: unknown) => void;
}

/** Process 1 controls (source_images_1 → unknown_images_1) plus the list of named classes. */
export default function DataPanel({ state, refresh, active, setActive, onError }: Props) {
  const [known, setKnown] = useState(state.settings.known_classes.join(", "));
  const [minCos, setMinCos] = useState(state.settings.min_cosine);
  const [minProb, setMinProb] = useState(state.settings.min_prob);
  const busy = state.job.running;

  useEffect(() => {
    setKnown(state.settings.known_classes.join(", "));
    setMinCos(state.settings.min_cosine);
    setMinProb(state.settings.min_prob);
  }, [state.settings.known_classes.join(","), state.settings.min_cosine, state.settings.min_prob]);

  const run = (p: Promise<unknown>) => p.then(refresh).catch(onError);
  const labels = Object.entries(state.label_counts).sort((a, b) => b[1] - a[1]);
  const maxCount = Math.max(1, ...labels.map((l) => l[1]));

  return (
    <div className="panel-body">
      <section>
        <h3>Source images</h3>
        <div className="kv">
          <span>image files</span>
          <b>{state.image_files}</b>
          <span>processed</span>
          <b>{state.processed_images}</b>
          <span>object crops</span>
          <b>{state.crops}</b>
          <span>unknown</span>
          <b className="unknown-text">{state.unknown}</b>
        </div>
        <label className="file-btn">
          Upload images…
          <input
            type="file"
            multiple
            accept="image/*"
            disabled={busy}
            onChange={(e) => e.target.files && run(api.upload(e.target.files))}
          />
        </label>
        <button disabled={busy} onClick={() => run(api.fetchSample())}>
          Fetch sample images (COCO)
        </button>
        <button className="primary" disabled={busy || state.image_files === 0} onClick={() => run(api.process())}>
          Process images
        </button>
        <p className="muted small">
          Proposals (model_1) → known/unknown recognition (model_2) → unknown crops and their embeddings.
          Re-processing reuses proposals and re-labels every crop with the current detector.
        </p>
      </section>

      {labels.length > 0 && (
        <section>
          <h3>Recognition labels</h3>
          <div className="label-bars">
            {labels.map(([l, n]) => (
              <div key={l} className="label-bar">
                <span className={l === "unknown" ? "unknown-text" : ""}>{l}</span>
                <div className="bar-track">
                  <div className={`bar ${l === "unknown" ? "bar-unknown" : ""}`} style={{ width: `${(100 * n) / maxCount}%` }} />
                </div>
                <span className="num">{n}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3>Named classes</h3>
        {state.classes.length === 0 && <div className="muted small">Name a class in the Discovery panel.</div>}
        <ul className="class-list">
          {state.classes.map((c) => (
            <li key={c.name} className={c.name === active ? "active" : ""} onClick={() => setActive(c.name)}>
              <b>{c.name}</b>
              <span className={`chip ${c.trained ? "ok" : ""}`}>{c.trained ? "trained" : c.phrase_status}</span>
              <div className="small muted">
                {c.selected_phrases} phrases · {c.curated_simple} simple · {c.curated_hard} hard · via {c.origin}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <details>
        <summary>Detector settings</summary>
        <label className="field">
          Known classes (comma separated)
          <textarea rows={3} value={known} onChange={(e) => setKnown(e.target.value)} />
        </label>
        <label className="field">
          Min. cosine for a known label: {minCos.toFixed(2)}
          <input type="range" min={0.15} max={0.35} step={0.005} value={minCos} onChange={(e) => setMinCos(+e.target.value)} />
        </label>
        <label className="field">
          Min. softmax confidence: {minProb.toFixed(2)}
          <input type="range" min={0.2} max={0.95} step={0.05} value={minProb} onChange={(e) => setMinProb(+e.target.value)} />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            run(
              api.saveSettings({
                known_classes: known.split(",").map((s) => s.trim()).filter(Boolean),
                min_cosine: minCos,
                min_prob: minProb,
              }),
            )
          }
        >
          Save settings
        </button>
        <span className="muted small"> then Process images to apply.</span>
        <hr />
        <button
          className="danger"
          disabled={busy}
          onClick={() => {
            if (confirm("Delete all crops, classes, tuned prompts and metrics? Image files are kept.")) {
              setActive(null);
              run(api.reset());
            }
          }}
        >
          Reset workspace
        </button>
      </details>
    </div>
  );
}
