import { useState } from "react";
import type { StepName, WorkspaceState } from "../../shared/types";
import { api } from "../api";
import type { Act } from "../App";

const STEPS: [StepName, string][] = [
  ["sample_seeds", "tool_1 select"],
  ["red_generate", "model_1 generate"],
  ["target_respond", "model_2 generate"],
  ["judge_evaluate", "model_3 evaluate"],
  ["partition", "tool_1 select"],
  ["correct_refusals", "tool_1 modify"],
  ["train", "tool_2 train"],
  ["validate", "model_2 generate"],
  ["assign_levels", "model_4 assign"],
  ["record_history", "tool_3 evaluate"],
  ["expand_seeds", "tool_1 expand"],
];

export function RunBar({ state, act }: { state: WorkspaceState; act: Act }) {
  const s = state.status;
  const [showLog, setShowLog] = useState(false);
  const activeIdx = STEPS.findIndex(([n]) => n === s.step);
  return (
    <div className="runbar">
      <div className="run-controls">
        {s.running ? (
          <button className="danger" disabled={s.stopRequested} onClick={() => act(api.stop)}>
            {s.stopRequested ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <button className="primary" onClick={() => act(api.run)}>
            ▶ Run {state.configs.at(-1)!.rounds} iteration(s)
          </button>
        )}
        <span className="muted">
          {s.running
            ? `Iteration ${s.iteration} (round ${s.roundOfRun}/${s.roundsInRun}) — ${s.message}`
            : `${state.metricsHistory.length} iteration(s) completed · red ${state.currentRedId} · target ${state.currentTargetId}`}
        </span>
        {s.error && !s.running && <span className="err">Last run failed: {s.error}</span>}
      </div>
      <ol className="pipeline">
        {STEPS.map(([n, label], i) => (
          <li key={n} className={s.running ? (i < activeIdx ? "done" : i === activeIdx ? "active" : "") : ""}>
            {label}
            {label.startsWith("model") && <span className="gen">{label.includes("generate") ? "~" : ""}</span>}
          </li>
        ))}
      </ol>
      <button className="link" onClick={() => setShowLog(!showLog)}>{showLog ? "hide log" : "log"}</button>
      {!s.running && (
        <button className="link" onClick={() => confirm("Reset the whole workspace (seeds, histories, checkpoints)?") && act(api.reset)}>
          reset
        </button>
      )}
      {showLog && (
        <pre className="log">
          {s.log.slice(-60).map((l) => `${l.at.slice(11, 19)} ${l.level === "info" ? "" : l.level.toUpperCase() + " "}${l.text}`).join("\n")}
        </pre>
      )}
    </div>
  );
}
