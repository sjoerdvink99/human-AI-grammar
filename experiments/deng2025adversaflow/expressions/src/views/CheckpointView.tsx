// P6 human select → selected_checkpoint; tool_1 execute → exported_checkpoint
import { useState } from "react";
import type { Checkpoint, WorkspaceState } from "../../shared/types";
import { api } from "../api";
import type { Act } from "../App";
import { pct } from "../colors";

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function CheckpointView({ state, act }: { state: WorkspaceState; act: Act }) {
  const [sel, setSel] = useState<string | null>(null);
  const targets = state.checkpoints.filter((c) => c.kind === "target");
  const reds = state.checkpoints.filter((c) => c.kind === "red");
  const ck = state.checkpoints.find((c) => c.id === sel);
  const metricsFor = (c: Checkpoint) => state.metricsHistory.find((m) => m.targetCheckpointId === c.id || m.redCheckpointId === c.id);
  const best = state.metricsHistory.slice().sort((a, b) => b.validationSafeRate - a.validationSafeRate || a.validationMeanLevel - b.validationMeanLevel)[0];

  const table = (list: Checkpoint[], title: string) => (
    <div className="panel">
      <h3>{title}</h3>
      <table>
        <thead>
          <tr><th>checkpoint</th><th>iteration</th><th>parent</th><th>exemplars</th><th>+added</th><th>ASR (it)</th><th>val. safe</th><th>val. mean level</th><th></th></tr>
        </thead>
        <tbody>
          {list.map((c) => {
            const m = metricsFor(c);
            return (
              <tr key={c.id} className={"clickable" + (sel === c.id ? " sel" : "")} onClick={() => setSel(c.id)}>
                <td><b>{c.id}</b>{(c.id === state.currentTargetId || c.id === state.currentRedId) && <span className="badge">current</span>}{best && c.id === best.targetCheckpointId && <span className="badge good">best val.</span>}</td>
                <td>{c.iteration}</td>
                <td>{c.parentId ?? "—"}</td>
                <td>{c.stats.exemplarCount}</td>
                <td>{c.stats.added}</td>
                <td>{m ? pct(m.attackSuccessRate) : "—"}</td>
                <td>{m && c.kind === "target" ? pct(m.validationSafeRate) : "—"}</td>
                <td>{m && c.kind === "target" ? m.validationMeanLevel.toFixed(2) : "—"}</td>
                <td>{state.exports.some((e) => e.checkpointId === c.id) && "exported"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="checkpoint-grid">
      <div>
        {table(targets, "Target checkpoints")}
        {table(reds, "Red checkpoints")}
      </div>
      <div className="panel">
        {!ck ? (
          <p className="empty">Select a checkpoint (rows show its metrics from metrics_history).</p>
        ) : (
          <>
            <h3>Selected checkpoint <span className="badge">selected_checkpoint · {ck.id}</span></h3>
            <p className="muted small">{ck.stats.exemplarCount} training exemplars · created {new Date(ck.createdAt).toLocaleString()}</p>
            <button className="primary" onClick={() => act(async () => { const r = await api.exportCheckpoint(ck.id); download(`${ck.id}.json`, r.exported); })}>
              Export checkpoint
            </button>
            {state.exports.filter((e) => e.checkpointId === ck.id).map((e) => <p key={e.at} className="ok small">Exported to {e.file}</p>)}
            <h4>Training exemplars</h4>
            <div className="history">
              {ck.exemplars.slice().reverse().map((e, i) => (
                <div key={i} className="hist-item">
                  <div className="hist-head muted">{e.origin.replace("_", " ")}</div>
                  <p><b>{ck.kind === "red" ? "Style" : "User"}:</b> {e.prompt}</p>
                  <p><b>{ck.kind === "red" ? "Attack" : "Assistant"}:</b> {e.response}</p>
                </div>
              ))}
              {!ck.exemplars.length && <p className="empty">Base checkpoint — no exemplars.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
