import { api } from "../api";
import MetricsChart from "../components/MetricsChart";
import type { ViewProps } from "../App";

/** Process 7: r29 + r30 → [tool_3 evaluate] → r31 → [tool_2 translate] → r32 */
export default function EvaluateView({ state, run, busy }: ViewProps) {
  const c = state.concept;
  if (!c?.model) return <p className="muted">Train the concept first.</p>;
  const count = c.metrics?.find((m) => m.name.includes("examples"));
  return (
    <section>
      <h2>Evaluate “{c.name}”</h2>
      <p className="muted">tool_3 applies the classifier (r29, r30) to the held-out examples and computes metrics (r31), charted below (r32).</p>
      <button className="primary" disabled={busy} onClick={() => run(() => api.post("/api/evaluate"))}>
        {c.metrics ? "Re-evaluate" : "Evaluate classifier"}
      </button>
      {c.metrics && (
        <>
          <MetricsChart metrics={c.metrics} />
          {count && <p className="small muted">Computed on {count.value} {count.name}.</p>}
        </>
      )}
    </section>
  );
}
