import type { ReactNode } from 'react';

export function Busy({ label }: { label: ReactNode }) {
  return (
    <div className="busy">
      <span className="spinner" /> {label}
    </div>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="error">⚠ {error}</div> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
