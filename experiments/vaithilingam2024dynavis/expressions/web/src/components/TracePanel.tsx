import type { StepTrace } from "../../../shared/types";

export function TracePanel({ trace }: { trace: StepTrace[] }) {
  if (!trace.length) return <p className="muted small">Each transformation from the design is logged here as it runs.</p>;
  return (
    <ol className="trace">
      {trace.slice().reverse().map((t, i) => (
        <li key={i} className={`trace-${t.status}`}>
          <span className="badge">P{t.process}</span> <code>[{t.actor}]</code> {t.step}{" "}
          <span className="status">{t.status === "running" ? "…" : t.status === "done" ? "✓" : "✗"}</span>
          {t.detail && <div className="small muted">{t.detail}</div>}
        </li>
      ))}
    </ol>
  );
}
