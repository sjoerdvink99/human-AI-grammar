// Shows each transformation of a process with its status, so every design step is visible.
export type StepStatus = "pending" | "running" | "done" | "error";
export interface StepEntry {
  key: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export function StepLog({ steps }: { steps: StepEntry[] }) {
  if (!steps.length) return null;
  return (
    <ol className="steplog">
      {steps.map((s) => (
        <li key={s.key} className={s.status}>
          <span className="dot" />
          <code>{s.label}</code>
          {s.detail && <span className="detail"> — {s.detail}</span>}
        </li>
      ))}
    </ol>
  );
}
