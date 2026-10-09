// Session list + process 2 trigger + analysis view (processes 3 and 4 happen inside the analysis view).
import { useCallback, useEffect, useState } from "react";
import { api, AppState, Assessment, DIMENSIONS, EXERCISES, Job, PatientSession, SessionSummary, waitForJob } from "../api.ts";
import AnalysisView from "./AnalysisView.tsx";
import StepProgress from "./StepProgress.tsx";

const ASSESS_STEPS = ["tool_1 extract", "model select", "model evaluate", "tool_2 execute · tool_3 compose · tool_3 assign", "tool_4 translate"];

interface Detail {
  session: PatientSession;
  summary: SessionSummary;
  assessment: Assessment | null;
  currentRulesVersion: number;
}

export default function AssessView({ state, refresh, goTrain }: { state: AppState; refresh: () => Promise<void>; goTrain: () => void }) {
  const [selected, setSelected] = useState<string | null>(state.sessions[0]?.id ?? null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [error, setError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const load = useCallback(async (id: string) => {
    try {
      setDetail(await api.session(id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    setDetail(null);
    if (selected) load(selected);
  }, [selected, load]);

  const assess = async (id: string) => {
    setError(null);
    try {
      await waitForJob(await api.assess(id), (j) => setJobs((m) => ({ ...m, [id]: j })));
      setJobs((m) => {
        const { [id]: _, ...rest } = m;
        return rest;
      });
    } catch (e) {
      setError((e as Error).message);
    }
    await refresh();
    if (id === selected) await load(id);
  };

  const onUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    try {
      const s = await api.uploadSession(new FormData(e.currentTarget));
      setShowUpload(false);
      await refresh();
      setSelected(s.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const job = selected ? jobs[selected] : undefined;

  return (
    <div className="assess">
      <aside className="sidebar">
        <div className="row space">
          <h3>Sessions</h3>
          <button className="small-btn" onClick={() => setShowUpload((v) => !v)}>
            + New
          </button>
        </div>
        {showUpload && (
          <form className="upload-form" onSubmit={onUpload}>
            <input name="patient" placeholder="Patient name / ID" required />
            <select name="exercise">
              {Object.entries(EXERCISES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select name="side" defaultValue="right">
              <option value="left">Affected side: left</option>
              <option value="right">Affected side: right</option>
            </select>
            <label className="file">
              Affected motion CSV <input name="affected" type="file" accept=".csv" required />
            </label>
            <label className="file">
              Unaffected motion CSV <input name="unaffected" type="file" accept=".csv" required />
            </label>
            <label className="file">
              Exercise video (optional) <input name="video" type="file" accept="video/*" />
            </label>
            <button className="primary">Add session</button>
          </form>
        )}
        {state.sessions.length === 0 && (
          <div className="muted small">
            No sessions yet.{" "}
            <button className="link" onClick={() => api.demoSessions().then(refresh)}>
              Add demo patients
            </button>
          </div>
        )}
        <ul className="session-list">
          {state.sessions.map((s) => (
            <li key={s.id} className={s.id === selected ? "active" : ""} onClick={() => setSelected(s.id)}>
              <div className="row space">
                <b>{s.patient}</b>
                {jobs[s.id] ? <span className="spinner" /> : s.therapistDone ? <span className="pill ok">reviewed</span> : null}
              </div>
              <div className="muted small">
                {EXERCISES[s.exercise]} · affected {s.side}
              </div>
              {s.predictions && (
                <div className="mini-preds">
                  {DIMENSIONS.map((d) => (
                    <span key={d} className={`mini ${s.predictions![d].label}`} title={d}>
                      {d.split("_").map((w) => w[0].toUpperCase()).join("")}
                    </span>
                  ))}
                  <span className="muted small">rules v{s.rulesVersion}</span>
                </div>
              )}
            </li>
          ))}
        </ul>
        {state.sessions.length > 0 && (
          <button className="link small" onClick={() => api.demoSessions().then(refresh)}>
            Add missing demo patients
          </button>
        )}
      </aside>

      <section className="main">
        {error && <div className="error">{error}</div>}
        {!detail ? (
          <div className="empty">{selected ? "Loading…" : "Select or add a session."}</div>
        ) : (
          <>
            <div className="card row space">
              <div>
                <h2 style={{ margin: 0 }}>
                  {detail.session.patient} <span className="muted">· {EXERCISES[detail.session.exercise]}</span>
                </h2>
                <div className="muted small">
                  Affected arm: {detail.session.affected_motion.side} · {detail.session.affected_motion.frames.length} frames @ {detail.session.affected_motion.fps} fps ·{" "}
                  <a href={`/api/sessions/${detail.session.id}/motion/affected`}>affected.csv</a> ·{" "}
                  <a href={`/api/sessions/${detail.session.id}/motion/unaffected`}>unaffected.csv</a>
                </div>
              </div>
              <div className="row gap">
                {!state.assessment_model ? (
                  <button className="primary" onClick={goTrain}>
                    Train the model first →
                  </button>
                ) : (
                  <button className="primary" disabled={!!job} onClick={() => assess(detail.session.id)}>
                    {detail.assessment ? "Re-assess with current rules" : "Run assessment"}
                  </button>
                )}
              </div>
            </div>
            {job && (
              <div className="card">
                <StepProgress steps={ASSESS_STEPS} job={job} />
              </div>
            )}
            {detail.assessment ? (
              <AnalysisView
                key={detail.session.id}
                session={detail.session}
                assessment={detail.assessment}
                currentRulesVersion={detail.currentRulesVersion}
                onChange={async (a) => {
                  setDetail({ ...detail, assessment: a, currentRulesVersion: Math.max(detail.currentRulesVersion, a.analysis_view.rules.version) });
                  await refresh();
                }}
                onVideo={async (form) => {
                  await api.uploadVideo(detail.session.id, form);
                  await load(detail.session.id);
                  await refresh();
                }}
              />
            ) : (
              !job && <div className="empty">Not assessed yet. Run the assessment to get the analysis view.</div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
