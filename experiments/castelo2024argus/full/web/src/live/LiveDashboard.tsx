/**
 * live_dashboard_1 — [tool compose] of sensor_stream_1, object_detections_1*,
 * action_detections_1* and task_state_1 (process 1), with record controls (process 2).
 */
import { useEffect, useRef, useState } from "react";
import type { SensorSample } from "../../../shared/types.ts";
import { ConfBar, FrameOverlay, fmtT, gazePixel, labelColor } from "../common.tsx";
import { RecordControls } from "./RecordControls.tsx";
import { useLive } from "./useLive.ts";

export function LiveDashboard({ onOpenSession }: { onOpenSession: (id: string) => void }) {
  const [live, setLive] = useLive();
  const { sample, inference, task } = live;
  const order = task?.objects;
  const age = sample && inference ? sample.t - inference.t : null;
  const [, force] = useState(0);
  useEffect(() => {
    const i = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(i);
  }, []);

  return (
    <div className="live">
      <div className="live-toolbar">
        <span className={`dot ${live.connected ? "ok" : "bad"}`} /> {live.connected ? "Headset stream connected" : "Connecting…"}
        <span className="muted">· task: {task?.title ?? "—"} · models: {live.provider}</span>
        <div className="spacer" />
        <RecordControls
          status={live.recording}
          now={sample?.t ?? 0}
          saved={live.savedSession}
          onOpen={onOpenSession}
          onDismiss={() => setLive((s) => ({ ...s, savedSession: null }))}
        />
      </div>
      <div className="live-grid">
        <section className="panel camera-panel">
          <h3>
            Camera stream <span className="muted">t = {sample ? fmtT(sample.t) : "—"}</span>
          </h3>
          <div className="frame">
            {sample ? <img src={`/api/live/frame/${sample.frameId}`} alt="camera" /> : <div className="placeholder">waiting for headset…</div>}
            {sample && <FrameOverlay objects={inference?.objects ?? []} gaze={gazePixel(sample)} objectOrder={order} dashed />}
          </div>
          <p className="caption">
            Dashed boxes: latest object detections (computed on the frame from {age !== null ? `${(age / 1000).toFixed(1)} s` : "—"} ago). Cyan ring: gaze.
          </p>
          <div className="analysed">
            <div className="frame small">
              {inference ? <img src={`/api/live/frame/${inference.frameId}`} alt="analysed frame" /> : <div className="placeholder">no inference yet</div>}
              {inference && <FrameOverlay objects={inference.objects} objectOrder={order} />}
            </div>
            <PipelineStatus stage={live.stage} latency={inference?.latencyMs} failures={inference?.failures ?? []} />
          </div>
        </section>

        <section className="panel">
          <h3>Task step (model_3)</h3>
          {task && (
            <ol className="steps">
              {task.steps.map((s, i) => {
                const c = inference?.taskState.stepConfidences[i] ?? 0;
                const cur = inference?.taskState.step === i;
                return (
                  <li key={i} className={cur ? "current" : ""}>
                    <span className="stepname">
                      {i + 1}. {s}
                    </span>
                    <ConfBar value={c} color={cur ? "#e15759" : "#9aa5b1"} />
                  </li>
                );
              })}
            </ol>
          )}
          {inference?.taskState.error.detected ? (
            <div className="error-banner">⚠ Error detected: {inference.taskState.error.message}</div>
          ) : (
            <div className="ok-banner">No error detected</div>
          )}
          <h4>Reasoning</h4>
          <p className="reasoning">{inference?.taskState.reasoning ?? "—"}</p>

          <h3>Actions (model_2)</h3>
          <ul className="bars">
            {(inference?.actions ?? []).map((a, i) => (
              <li key={i}>
                <span className="lbl">{a.action}</span>
                <ConfBar value={a.confidence} color="#f28e2b" />
              </li>
            ))}
            {!inference?.actions.length && <li className="muted">none</li>}
          </ul>

          <h3>Objects (model_1)</h3>
          <ul className="bars">
            {(inference?.objects ?? [])
              .slice()
              .sort((a, b) => b.confidence - a.confidence)
              .map((o, i) => (
                <li key={i}>
                  <span className="lbl">
                    <i className="swatch" style={{ background: labelColor(o.label, order) }} />
                    {o.label}
                  </span>
                  <ConfBar value={o.confidence} color={labelColor(o.label, order)} />
                </li>
              ))}
            {!inference?.objects.length && <li className="muted">none</li>}
          </ul>
        </section>

        <section className="panel sensors">
          <h3>Sensors</h3>
          <h4>Depth</h4>
          <DepthCanvas sample={sample} />
          <h4>Head pose &amp; gaze</h4>
          {sample && (
            <table className="kv">
              <tbody>
                <tr>
                  <td>position</td>
                  <td>{sample.head.position.map((v) => v.toFixed(2)).join(", ")} m</td>
                </tr>
                <tr>
                  <td>yaw / pitch</td>
                  <td>
                    {((sample.head.yaw * 180) / Math.PI).toFixed(0)}° / {((sample.head.pitch * 180) / Math.PI).toFixed(0)}°
                  </td>
                </tr>
                <tr>
                  <td>gaze hit</td>
                  <td>{sample.gaze.hit ? sample.gaze.hit.map((v) => v.toFixed(2)).join(", ") : "—"}</td>
                </tr>
              </tbody>
            </table>
          )}
          <h4>IMU gyro (yaw rate, last 12 s)</h4>
          <Sparkline values={live.recent.map((s) => s.imu.gyro[1])} />
          <h4>Model confidence over time</h4>
          <Sparkline values={live.inferenceHistory.map((r) => r.taskState.stepConfidences[r.taskState.step] ?? 0)} color="#e15759" fixed />
          <h4 className="muted">Simulator ground truth</h4>
          {sample?.truth && (
            <p className="truth">
              step {sample.truth.step + 1} · {sample.truth.action}
              {sample.truth.error ? ` · ⚠ ${sample.truth.error}` : ""}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function PipelineStatus({ stage, latency, failures }: { stage: { stage: string; since: number }; latency?: Record<string, number>; failures: string[] }) {
  const roles = [
    ["model_1", "object detection"],
    ["model_2", "action recognition"],
    ["model_3", "step & error"],
  ];
  return (
    <div className="pipeline">
      <h4>Model pipeline</h4>
      {roles.map(([r, name]) => (
        <div key={r} className={`stage ${stage.stage === r ? "busy" : ""}`}>
          <b>{r}</b> {name}
          <span className="muted">
            {stage.stage === r ? ` running ${((Date.now() - stage.since) / 1000).toFixed(0)} s…` : latency ? ` ${(latency[r] / 1000).toFixed(1)} s` : ""}
          </span>
        </div>
      ))}
      {failures.map((f, i) => (
        <div key={i} className="failure">
          {f}
        </div>
      ))}
    </div>
  );
}

function DepthCanvas({ sample }: { sample: SensorSample | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !sample) return;
    const g = c.getContext("2d")!;
    g.fillStyle = "#111";
    g.fillRect(0, 0, c.width, c.height);
    for (const d of sample.depth) {
      const v = Math.max(0, Math.min(1, 1 - (d.depth - 0.5) / 2.5));
      g.fillStyle = `hsl(${240 - v * 240},80%,${25 + v * 35}%)`;
      g.fillRect(d.u * c.width - 6, d.v * c.height - 6, 12, 12);
    }
  }, [sample]);
  return <canvas ref={ref} width={240} height={135} className="depth" />;
}

function Sparkline({ values, color = "#4e79a7", fixed }: { values: number[]; color?: string; fixed?: boolean }) {
  const W = 240;
  const H = 40;
  if (values.length < 2) return <svg width={W} height={H} className="spark" />;
  const lo = fixed ? 0 : Math.min(...values);
  const hi = fixed ? 1 : Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * W},${H - ((v - lo) / (hi - lo || 1)) * (H - 4) - 2}`).join(" ");
  return (
    <svg width={W} height={H} className="spark">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} />
    </svg>
  );
}
