import type { ActionDetection, ObjectDetection, TaskState } from "../../shared/types.ts";
import { labelColor, parseSteps } from "../../shared/tools.ts";
import { ConfidenceBar } from "./FrameOverlay.tsx";

export function TaskStatePanel({ task, state }: { task: string; state: TaskState | null }) {
  const steps = parseSteps(task);
  return (
    <div className="panel">
      <h3>
        Task state {state && <span className={`badge ${state.status}`}>{state.status.replace("_", " ")}</span>}
      </h3>
      {!state && <p className="muted">No task state yet.</p>}
      <ol className="steps">
        {steps.map((s, i) => {
          const n = i + 1;
          const done = state?.completedSteps.includes(n);
          const current = state?.currentStep === n;
          return (
            <li key={n} className={`${done ? "done" : ""} ${current ? "current" : ""}`}>
              <span className="mark">{done ? "✓" : current ? "▶" : "○"}</span> {s}
            </li>
          );
        })}
      </ol>
      {state?.error && <p className="error">⚠ {state.error}</p>}
      {state && (
        <div className="row small">
          confidence <ConfidenceBar value={state.confidence} />
        </div>
      )}
    </div>
  );
}

export function ActionsPanel({ actions }: { actions: ActionDetection[] }) {
  return (
    <div className="panel">
      <h3>Actions</h3>
      {actions.length === 0 && <p className="muted">None.</p>}
      <table className="preds">
        <tbody>
          {actions.map((a, i) => (
            <tr key={i}>
              <td><span className="swatch" style={{ background: labelColor(a.label) }} />{a.label}</td>
              <td><ConfidenceBar value={a.confidence} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ObjectsPanel({ objects }: { objects: ObjectDetection[] }) {
  return (
    <div className="panel">
      <h3>Objects</h3>
      {objects.length === 0 && <p className="muted">None.</p>}
      <table className="preds">
        <tbody>
          {[...objects].sort((a, b) => b.confidence - a.confidence).map((o, i) => (
            <tr key={i}>
              <td><span className="swatch" style={{ background: labelColor(o.label) }} />{o.label}</td>
              <td><ConfidenceBar value={o.confidence} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
