import { useState } from "react";

/** Runs an async step with loading + error state (for every generative or tool step). */
export function useStep() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run, setError };
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy)
    return (
      <div className="status busy">
        <span className="spinner" /> {busy}
      </div>
    );
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: Record<T, string>;
  value: T | null;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="choices">
      {(Object.keys(options) as T[]).map((k) => {
        const [head, ...rest] = options[k].split(/ — |: /);
        return (
          <button
            key={k}
            className={`choice ${value === k ? "selected" : ""}`}
            onClick={() => onChange(k)}
            disabled={disabled}
          >
            <strong>{head}</strong>
            {rest.length > 0 && <span>{rest.join(" — ")}</span>}
          </button>
        );
      })}
    </div>
  );
}
