// Shared UI pieces: a transformation button labelled with its design actor/operation, and status lines.
import type { ReactNode } from "react";

type StepProps = {
  op: string; // e.g. "model_1 decompose"
  generative?: boolean;
  label: string;
  onClick: () => void;
  busy?: string | null;
  disabled?: boolean;
};

export function StepButton({ op, generative, label, onClick, busy, disabled }: StepProps) {
  const actor = op.split(" ")[0].replace(/_\d+$/, "");
  const running = busy === op;
  return (
    <button className={`step step-${actor}`} onClick={onClick} disabled={disabled || !!busy} title={`[${op}]${generative ? "~" : ""}`}>
      <span className="op">[{op}]{generative ? "~" : ""}</span> {running ? <span className="spinner" /> : null}
      {running ? "working…" : label}
    </button>
  );
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (error) return <div className="error">⚠ {error}</div>;
  if (busy) return <div className="busy"><span className="spinner" /> Running [{busy}] — model calls can take up to a minute.</div>;
  return null;
}

export function Panel({ title, rep, children, actions }: { title: string; rep?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel">
      <header>
        <h3>{title} {rep ? <code className="rep">{rep}</code> : null}</h3>
        <div className="actions">{actions}</div>
      </header>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
