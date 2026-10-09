// Process 1: (training_motions + training_annotations) → [tool_1 extract] → (training_features) → [model train] → (assessment_model)
import { useState } from "react";
import { api, AppState, DIMENSIONS, DIMENSION_LABELS, Job, waitForJob } from "../api.ts";
import StepProgress from "./StepProgress.tsx";

const TRAIN_STEPS = ["tool_1 extract", "model train"];

export default function TrainView({ state, refresh }: { state: AppState; refresh: () => Promise<void> }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(30);
  const t = state.training;
  const model = state.assessment_model;
  const features = t?.training_features;
  const labels = new Map(t?.training_annotations.map((a) => [a.session_id, a]));

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const onUpload = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    run(() => api.uploadTraining(form));
  };

  return (
    <main className="page">
      <section className="card">
        <h2>Training data <span className="tag">training_motions · training_annotations</span></h2>
        <p className="muted">
          Motion recordings of the affected and unaffected arm per session, with a therapist's quality labels for each dimension.
        </p>
        <div className="row gap">
          <label>
            Sessions <input type="number" min={8} max={80} value={n} onChange={(e) => setN(Number(e.target.value))} style={{ width: 64 }} />
          </label>
          <button disabled={busy} onClick={() => run(() => api.demoTraining(n))}>
            Generate demo training set
          </button>
          <span className="muted">or</span>
          <form className="row gap" onSubmit={onUpload}>
            <label className="file">
              motions.csv <input name="motions" type="file" accept=".csv" required />
            </label>
            <label className="file">
              annotations.csv <input name="annotations" type="file" accept=".csv" required />
            </label>
            <button disabled={busy}>Upload</button>
          </form>
        </div>
        <details className="muted small">
          <summary>CSV formats</summary>
          <p>
            <b>motions.csv</b>: <code>session_id, exercise (forward_reach|lateral_raise), arm (affected|unaffected), side (left|right of the affected arm), t,</code> then{" "}
            <code>&lt;joint&gt;_x, _y, _z</code> for head, spine_shoulder, spine_base, shoulder/elbow/wrist _left/_right (metres, y up).
          </p>
          <p>
            <b>annotations.csv</b>: <code>session_id, range_of_motion, smoothness, compensation</code> with values normal|impaired.
          </p>
        </details>
        {t && (
          <p>
            Loaded <b>{t.sessions.length}</b> sessions ({t.source}).{" "}
            {DIMENSIONS.map((d) => (
              <span key={d} className="pill">
                {DIMENSION_LABELS[d]}: {t.training_annotations.filter((a) => a[d] === "impaired").length} impaired
              </span>
            ))}
          </p>
        )}
      </section>

      <section className="card">
        <div className="row space">
          <h2>Train the assessment model</h2>
          <button className="primary" disabled={!t || busy} onClick={() => run(async () => waitForJob(await api.train(), setJob))}>
            {model ? "Retrain" : "Extract features & train"}
          </button>
        </div>
        {job && <StepProgress steps={TRAIN_STEPS} job={job} />}
        {error && <div className="error">{error}</div>}
      </section>

      {model && (
        <section className="card">
          <h2>
            Assessment model <span className="tag">assessment_model · numeric</span>
          </h2>
          <p className="muted small">
            Trained {new Date(model.trainedAt).toLocaleString()} on {model.nTraining} sessions. Logistic scorer per dimension over z-scored features
            (a_ = affected arm, d_ = affected − unaffected).
          </p>
          <div className="model-grid">
            {DIMENSIONS.map((d) => {
              const w = model.dimensions[d].weights;
              const max = Math.max(1, ...w.map(Math.abs));
              const nz = model.columns.map((c, i) => ({ c, w: w[i] })).filter((x) => x.w !== 0).sort((a, b) => Math.abs(b.w) - Math.abs(a.w));
              return (
                <div key={d} className="model-dim">
                  <h3>
                    {DIMENSION_LABELS[d]} <span className="muted small">training accuracy {(model.trainingAccuracy[d] * 100).toFixed(0)}%</span>
                  </h3>
                  <div className="small muted">bias {model.dimensions[d].bias.toFixed(2)}</div>
                  {nz.map(({ c, w }) => (
                    <div key={c} className="weight-row">
                      <span className="weight-name">{c}</span>
                      <span className="weight-bar">
                        <span className="axis" />
                        <span
                          className={w > 0 ? "bar pos" : "bar neg"}
                          style={{ width: `${(Math.abs(w) / max) * 50}%`, left: w > 0 ? "50%" : `${50 - (Math.abs(w) / max) * 50}%` }}
                        />
                      </span>
                      <span className="weight-val">{w.toFixed(2)}</span>
                    </div>
                  ))}
                  {nz.length === 0 && <div className="muted small">no non-zero weights</div>}
                </div>
              );
            })}
          </div>
          <p className="small">
            <span className="muted">Positive weight → more likely normal. </span>
            {model.rationale}
          </p>
        </section>
      )}

      {features && (
        <section className="card">
          <h2>
            Training features <span className="tag">training_features · tabular</span>
          </h2>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>session</th>
                  {features.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                  {DIMENSIONS.map((d) => (
                    <th key={d} className="label-col">
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {features.rows.map((r) => (
                  <tr key={r.session_id}>
                    <td>{r.session_id}</td>
                    {r.values.map((v, i) => (
                      <td key={i} className="num">
                        {Number.isInteger(v) ? v : v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2)}
                      </td>
                    ))}
                    {DIMENSIONS.map((d) => {
                      const l = labels.get(r.session_id)?.[d];
                      return (
                        <td key={d} className={`label-col ${l}`}>
                          {l ?? "–"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
