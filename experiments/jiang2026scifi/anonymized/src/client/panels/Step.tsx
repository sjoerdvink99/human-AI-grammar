// Shows one transformation of the design with its status and output.
import type { ReactNode } from "react";

export type StepStatus = "idle" | "running" | "done" | "error";

export function Step(props: {
  actor: string;
  op: string;
  output: string;
  status: StepStatus;
  generative?: boolean;
  error?: string;
  children?: ReactNode;
  open?: boolean;
}) {
  const { actor, op, output, status, generative, error, children, open } = props;
  if (status === "idle") return null;
  return (
    <details className={`step ${status}`} open={open ?? status !== "done"}>
      <summary>
        <span className={`actor ${actor.split("_")[0]}`}>
          [{actor} {op}]{generative ? "~" : ""}
        </span>{" "}
        → <code>{output}</code>
        <span className="status">{status === "running" ? <span className="spinner" /> : status === "error" ? "failed" : "✓"}</span>
      </summary>
      {status === "error" && <div className="error">{error}</div>}
      {status === "done" && <div className="step-body">{children}</div>}
    </details>
  );
}

export function Json({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}
