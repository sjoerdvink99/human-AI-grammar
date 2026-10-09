/**
 * Process 4 — temporal_inspection_1: video_1 + model_timeline_1 linked at timestamp_1,
 * with confidence_threshold_1 filtering predictions_1 into visible_predictions_1.
 */
import { useMemo, useState } from "react";
import type { Session } from "../../../../shared/types.ts";
import { ConfBar, fmtT, labelColor } from "../../common.tsx";
import { filterByConfidence, frameAt, predictionsAt } from "../sessionUtils.ts";
import { Timeline, stepColor } from "./Timeline.tsx";
import { VideoPlayer } from "./VideoPlayer.tsx";

export function TemporalView({ session, timestamp, setTimestamp }: { session: Session; timestamp: number; setTimestamp: (t: number) => void }) {
  const [threshold, setThreshold] = useState(0.5);
  const frame = useMemo(() => frameAt(session, timestamp), [session, timestamp]);
  const predictions = useMemo(() => predictionsAt(session, timestamp), [session, timestamp]);
  const visible = useMemo(() => filterByConfidence(predictions, threshold), [predictions, threshold]);
  const hidden = predictions && visible ? predictions.objects.length - visible.objects.length + predictions.actions.length - visible.actions.length : 0;
  const n = session.task.steps.length;

  return (
    <section className="panel temporal">
      <h3>Temporal view</h3>
      <div className="temporal-top">
        <VideoPlayer session={session} frame={frame} visible={visible} timestamp={timestamp} setTimestamp={setTimestamp} threshold={threshold} />
        <div className="predictions">
          <h4>Predictions at {fmtT(timestamp)}</h4>
          <label className="threshold">
            Confidence threshold <b>{threshold.toFixed(2)}</b>
            <input type="range" min={0} max={1} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          </label>
          {visible ? (
            <>
              <div className="pred-step" style={{ borderColor: stepColor(visible.taskState.step, n) }}>
                Step {visible.taskState.step + 1}: {session.task.steps[visible.taskState.step] ?? "not started"}
                <ConfBar value={visible.taskState.stepConfidences[visible.taskState.step] ?? 0} color={stepColor(visible.taskState.step, n)} threshold={threshold} />
              </div>
              {visible.taskState.error.detected && <div className="error-banner">⚠ {visible.taskState.error.message}</div>}
              {frame?.truth && (
                <div className="truth">
                  truth: step {frame.truth.step + 1} · {frame.truth.action}
                  {frame.truth.error ? ` · ⚠ ${frame.truth.error}` : ""}
                </div>
              )}
              <h5>Actions</h5>
              <ul className="bars">
                {visible.actions.map((a, i) => (
                  <li key={i}>
                    <span className="lbl">{a.action}</span>
                    <ConfBar value={a.confidence} color="#f28e2b" threshold={threshold} />
                  </li>
                ))}
                {!visible.actions.length && <li className="muted">none above threshold</li>}
              </ul>
              <h5>Objects</h5>
              <ul className="bars">
                {visible.objects.map((o, i) => (
                  <li key={i}>
                    <span className="lbl">
                      <i className="swatch" style={{ background: labelColor(o.label, session.task.objects) }} />
                      {o.label}
                    </span>
                    <ConfBar value={o.confidence} color={labelColor(o.label, session.task.objects)} threshold={threshold} />
                  </li>
                ))}
                {!visible.objects.length && <li className="muted">none above threshold</li>}
              </ul>
              {hidden > 0 && <p className="muted">{hidden} prediction(s) below threshold hidden</p>}
              <p className="reasoning">{visible.taskState.reasoning}</p>
            </>
          ) : (
            <p className="muted">No model cycle before this moment.</p>
          )}
        </div>
      </div>
      <Timeline session={session} timestamp={timestamp} setTimestamp={setTimestamp} threshold={threshold} />
    </section>
  );
}
