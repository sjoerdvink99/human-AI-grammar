import { APP_BY_ID } from "../../../shared/catalog";
import type { AppAssignment, AppDecisions, AppRecommendation, CostMatrix, Zone } from "../../../shared/types";

export type Stage = "setup" | "select" | "evaluate" | "compose" | "assign" | "execute" | "translate" | "review" | "done" | "error";

export interface PipelineState {
  stage: Stage;
  recommendations: AppRecommendation[]; // recommended_apps_1 + relevance_scores_1
  costMatrix: CostMatrix | null; // cost_matrix_1
  assignmentPrompt: string; // assignment_prompt_1
  assignments: AppAssignment[]; // app_assignments_1
  optimizedZones: Zone[]; // optimized_zones_1
  dropped: string[];
  error: string | null;
}

export const emptyPipeline: PipelineState = {
  stage: "setup", recommendations: [], costMatrix: null, assignmentPrompt: "", assignments: [], optimizedZones: [], dropped: [], error: null,
};

const STEPS: { stage: Stage; label: string; actor: string }[] = [
  { stage: "select", label: "Recommend apps for the goal", actor: "model select" },
  { stage: "evaluate", label: "Score app × zone placement costs", actor: "tool evaluate" },
  { stage: "compose", label: "Compose assignment prompt", actor: "tool compose" },
  { stage: "assign", label: "Assign apps to zones", actor: "model assign" },
  { stage: "execute", label: "Validate & optimize zones", actor: "tool execute" },
  { stage: "translate", label: "Build suggested workspace", actor: "tool translate" },
];
const order = STEPS.map((s) => s.stage);

export function PipelineView({ p, zoneNames }: { p: PipelineState; zoneNames: Record<string, string> }) {
  const idx = order.indexOf(p.stage);
  const doneAll = p.stage === "review" || p.stage === "done";
  return (
    <div className="pipeline">
      <ol className="steps">
        {STEPS.map((s, i) => {
          const state = doneAll || i < idx ? "done" : i === idx ? (p.stage === "error" ? "error" : "active") : "todo";
          return (
            <li key={s.stage} className={state}>
              <span className="badge">{state === "done" ? "✓" : state === "active" ? <span className="spinner" /> : i + 1}</span>
              {s.label} <code>{s.actor}</code>
            </li>
          );
        })}
      </ol>
      {p.error && <div className="error">⚠ {p.error}</div>}

      {p.recommendations.length > 0 && (
        <details open>
          <summary>Recommended apps &amp; relevance</summary>
          {p.recommendations.map((r) => (
            <div key={r.appId} className="score-row" title={r.reason}>
              <span className="swatch" style={{ background: APP_BY_ID[r.appId]?.color }} />
              <span className="name">{APP_BY_ID[r.appId]?.name}</span>
              <span className="bar"><span style={{ width: `${r.relevance * 100}%` }} /></span>
              <span className="num">{r.relevance.toFixed(2)}</span>
              <div className="reason">{r.reason}</div>
            </div>
          ))}
        </details>
      )}

      {p.costMatrix && (
        <details>
          <summary>Cost matrix (lower = better fit)</summary>
          <table className="matrix">
            <thead>
              <tr><th />{p.costMatrix.zoneIds.map((z) => <th key={z}>{zoneNames[z] ?? z}</th>)}</tr>
            </thead>
            <tbody>
              {p.costMatrix.appIds.map((a, i) => (
                <tr key={a}>
                  <th>{APP_BY_ID[a]?.name}</th>
                  {p.costMatrix!.costs[i].map((c, j) => (
                    <td key={j} style={{ background: `rgba(220, 38, 38, ${c * 0.55})` }}>{c >= 1 ? "✕" : c.toFixed(2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {p.assignmentPrompt && (
        <details>
          <summary>Assignment prompt</summary>
          <pre className="prompt">{p.assignmentPrompt}</pre>
        </details>
      )}

      {p.assignments.length > 0 && (
        <details open={p.stage === "review"}>
          <summary>Assignments</summary>
          <ul className="assignments">
            {p.assignments.map((a) => (
              <li key={a.appId + a.zoneId}>
                <b>{APP_BY_ID[a.appId]?.name ?? a.appId}</b> → {zoneNames[a.zoneId] ?? a.zoneId}
                <div className="reason">{a.rationale}</div>
              </li>
            ))}
          </ul>
          {p.dropped.length > 0 && <div className="hint">Discarded invalid/duplicate assignments: {p.dropped.join(", ")}</div>}
        </details>
      )}
    </div>
  );
}

export function DecisionList({ appIds, decisions, onDecide }: { appIds: string[]; decisions: AppDecisions; onDecide: (a: string, d: "accept" | "reject") => void }) {
  return (
    <div className="decisions">
      {appIds.map((a) => (
        <div key={a} className="decision-row">
          <span className="swatch" style={{ background: APP_BY_ID[a]?.color }} />
          <span className="name">{APP_BY_ID[a]?.name}</span>
          <button className={decisions[a] === "accept" ? "on accept" : ""} onClick={() => onDecide(a, "accept")}>Keep</button>
          <button className={decisions[a] === "reject" ? "on reject" : ""} onClick={() => onDecide(a, "reject")}>Drop</button>
        </div>
      ))}
    </div>
  );
}
