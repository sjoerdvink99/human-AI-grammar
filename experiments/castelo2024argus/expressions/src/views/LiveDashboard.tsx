// Process 1 (live_dashboard) and Process 2 (record_start / record_stop).
import { useEffect, useRef, useState } from "react";
import { api, fmtTime } from "../api.ts";
import { FrameOverlay } from "../components/FrameOverlay.tsx";
import { ActionsPanel, ObjectsPanel, TaskStatePanel } from "../components/PredictionPanels.tsx";
import type { PerceptionEntry, SessionSummary } from "../../shared/types.ts";

interface Status {
  streaming: boolean;
  perception: boolean;
  taskDescription: string;
  recording: { id: string; name: string; frames: number; perception: number; startedAt: string } | null;
}
interface LiveFrameMsg {
  seq: number;
  t: number;
  url: string;
  gaze: [number, number];
  recording: Status["recording"];
}

export function LiveDashboard({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [frame, setFrame] = useState<LiveFrameMsg | null>(null);
  const [entries, setEntries] = useState<PerceptionEntry[]>([]);
  const [stage, setStage] = useState<{ stage: string; frameSeq: number } | null>(null);
  const [taskDraft, setTaskDraft] = useState<string | null>(null);
  const [recName, setRecName] = useState("");
  const [lastSaved, setLastSaved] = useState<SessionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAnalysed, setShowAnalysed] = useState(false);
  const imgCache = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const es = new EventSource("/api/live/events");
    es.addEventListener("status", (e) => setStatus(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("frame", (e) => {
      const f: LiveFrameMsg = JSON.parse((e as MessageEvent).data);
      // preload so the visible frame never flashes blank
      const img = new Image();
      img.onload = () => setFrame(f);
      img.src = f.url;
      imgCache.current = img;
      setStatus((s) => (s ? { ...s, recording: f.recording } : s));
    });
    es.addEventListener("stage", (e) => setStage(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("perception", (e) => {
      const entry: PerceptionEntry = JSON.parse((e as MessageEvent).data);
      setEntries((prev) => (prev.some((p) => p.frameSeq === entry.frameSeq) ? prev : [...prev.slice(-29), entry]));
      setStage(null);
    });
    es.onerror = () => setError("Lost connection to the server — retrying…");
    es.onopen = () => setError(null);
    return () => es.close();
  }, []);

  const latest = entries[entries.length - 1];
  const call = (p: Promise<unknown>) => p.catch((e) => setError(String(e.message ?? e)));

  const toggle = (what: "stream" | "perception", on: boolean) => call(api<Status>(`/api/live/${what}`, { body: { on } }).then(setStatus));
  const applyTask = () => taskDraft != null && call(api<Status>("/api/live/task", { body: { taskDescription: taskDraft } }).then((s) => { setStatus(s); setTaskDraft(null); }));
  const recordStart = () => call(api<Status>("/api/record/start", { body: { name: recName } }).then((s) => { setStatus(s); setLastSaved(null); }));
  const recordStop = () =>
    call(api<{ session: SessionSummary | null; status: Status }>("/api/record/stop", { body: {} }).then((r) => { setStatus(r.status); setLastSaved(r.session); setRecName(""); }));

  if (!status) return <div className="loading">Connecting to sensor stream…</div>;
  const rec = status.recording;
  const age = latest && frame ? frame.t - latest.t : null;

  return (
    <div className="live">
      <div className="toolbar">
        <label className="switch">
          <input type="checkbox" checked={status.streaming} onChange={(e) => toggle("stream", e.target.checked)} /> Sensor stream
        </label>
        <label className="switch">
          <input type="checkbox" checked={status.perception} onChange={(e) => toggle("perception", e.target.checked)} /> Perception models
        </label>
        {status.perception && (
          <span className="pipeline">
            {(["objects", "actions", "taskState"] as const).map((s, i) => (
              <span key={s} className={`stage ${stage?.stage === s ? "running" : ""}`}>
                model_{i + 1} {s === "taskState" ? "task state" : s}
              </span>
            ))}
          </span>
        )}
        <span className="spacer" />
        {!rec ? (
          <>
            <input className="rec-name" placeholder="Session name (optional)" value={recName} onChange={(e) => setRecName(e.target.value)} />
            <button className="rec" onClick={recordStart}>● Record</button>
          </>
        ) : (
          <>
            <span className="rec-live">● REC {rec.name} — {rec.frames} frames, {rec.perception} predictions</span>
            <button onClick={recordStop}>■ Stop</button>
          </>
        )}
      </div>
      {error && <div className="banner error">{error}</div>}
      {lastSaved && (
        <div className="banner ok">
          Saved “{lastSaved.name}” ({fmtTime(lastSaved.duration)}, {lastSaved.perceptionCount} perception cycles).{" "}
          <button className="link" onClick={() => onOpenSession(lastSaved.id)}>Open session →</button>
        </div>
      )}

      <div className="live-grid">
        <section className="live-video">
          <div className="section-head">
            <h2>Egocentric view</h2>
            <label className="small"><input type="checkbox" checked={showAnalysed} onChange={(e) => setShowAnalysed(e.target.checked)} /> show analysed frame</label>
          </div>
          {frame ? (
            <FrameOverlay
              src={showAnalysed && latest ? `/api/live/frame/${latest.frameSeq}.png` : frame.url}
              objects={latest?.objects}
              gaze={showAnalysed ? undefined : frame.gaze}
              dimmed={!showAnalysed && age != null && age > 4}
              caption={`t=${fmtTime(frame.t)} · frame #${frame.seq}` + (latest ? ` · detections from #${latest.frameSeq} (${age?.toFixed(1)} s ago)` : "")}
            />
          ) : (
            <div className="frame placeholder">Stream is off.</div>
          )}
          <History entries={entries} />
        </section>
        <aside className="live-side">
          <div className="panel">
            <h3>Task description</h3>
            <textarea rows={8} value={taskDraft ?? status.taskDescription} onChange={(e) => setTaskDraft(e.target.value)} />
            {taskDraft != null && (
              <div className="row">
                <button onClick={applyTask}>Apply</button>
                <button className="ghost" onClick={() => setTaskDraft(null)}>Cancel</button>
              </div>
            )}
          </div>
          <TaskStatePanel task={status.taskDescription} state={latest?.taskState ?? null} />
          <ActionsPanel actions={latest?.actions ?? []} />
          <ObjectsPanel objects={latest?.objects ?? []} />
          {latest && latest.errors.length > 0 && <div className="panel error small">{latest.errors.join("\n")}</div>}
          {!status.perception && <p className="muted small">Turn on “Perception models” to run object, action and task-state models on the stream.</p>}
        </aside>
      </div>
    </div>
  );
}

function History({ entries }: { entries: PerceptionEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="history">
      <h3>Recent perception cycles</h3>
      <table className="preds">
        <thead>
          <tr><th>t</th><th>step</th><th>top action</th><th>objects</th><th>latency (obj / act / state)</th></tr>
        </thead>
        <tbody>
          {[...entries].reverse().slice(0, 8).map((e) => (
            <tr key={e.frameSeq}>
              <td>{fmtTime(e.t)}</td>
              <td>{e.taskState ? `${e.taskState.currentStep} ${e.taskState.status === "error" ? "⚠" : ""}` : "–"}</td>
              <td>{e.actions[0]?.label ?? "–"}</td>
              <td>{e.objects.length}</td>
              <td className="muted">{(e.latencyMs.objects / 1000).toFixed(1)} / {(e.latencyMs.actions / 1000).toFixed(1)} / {(e.latencyMs.taskState / 1000).toFixed(1)} s</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
