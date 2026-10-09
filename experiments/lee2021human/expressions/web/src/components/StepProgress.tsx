import type { Job } from "../api.ts";

/** Shows which design step a running pipeline is in. */
export default function StepProgress({ steps, job }: { steps: string[]; job: Job }) {
  const current = job.steps.at(-1);
  const idx = current ? steps.indexOf(current) : -1;
  return (
    <ol className="steps">
      {steps.map((s, i) => {
        const state = job.status === "done" || i < idx ? "done" : i === idx ? (job.status === "error" ? "failed" : "active") : "todo";
        return (
          <li key={s} className={`step ${state}`}>
            <span className="dot">{state === "done" ? "✓" : state === "failed" ? "✕" : state === "active" ? <span className="spinner" /> : i + 1}</span>
            <code>[{s}]</code>
            {s.startsWith("model") && state === "active" && <span className="muted small"> calling model…</span>}
          </li>
        );
      })}
    </ol>
  );
}
