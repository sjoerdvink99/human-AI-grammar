export interface Step {
  label: string;
  status: "pending" | "running" | "done" | "error";
  ms?: number;
  detail?: string;
}

export function StepTracker({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={i} className={s.status}>
          <span className="dot">{s.status === "done" ? "✓" : s.status === "error" ? "!" : s.status === "running" ? "◌" : "·"}</span>
          <span className="lbl">{s.label}</span>
          <span className="det">
            {s.detail}
            {s.ms !== undefined && ` · ${(s.ms / 1000).toFixed(1)}s`}
          </span>
        </li>
      ))}
    </ol>
  );
}
