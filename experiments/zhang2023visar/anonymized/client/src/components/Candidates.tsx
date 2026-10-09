import { useCallback, useState } from "react";

/** Handles a generative (~) step: loading, error, regenerate. */
export function useGen<T>() {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<T>) => {
    setLoading(true);
    setError(null);
    try {
      const v = await fn();
      setData(v);
      return v;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);
  return { data, setData, loading, error, run };
}

export function Status({ loading, error, label, onRetry }: { loading: boolean; error: string | null; label?: string; onRetry?: () => void }) {
  if (loading)
    return (
      <div className="status">
        <span className="spinner" /> {label ?? "Model is thinking…"}
      </div>
    );
  if (error)
    return (
      <div className="status error">
        {error} {onRetry && <button onClick={onRetry}>Retry</button>}
      </div>
    );
  return null;
}

/** A collection (…)* with selection by a human: multi (checkboxes) or single (radio). */
export function Candidates({
  items,
  selected,
  onChange,
  multi = true,
  render,
}: {
  items: string[];
  selected: string[];
  onChange: (s: string[]) => void;
  multi?: boolean;
  render?: (s: string) => React.ReactNode;
}) {
  const toggle = (it: string) => {
    if (!multi) return onChange([it]);
    onChange(selected.includes(it) ? selected.filter((x) => x !== it) : [...selected, it]);
  };
  return (
    <ul className="candidates">
      {items.map((it) => (
        <li key={it} className={selected.includes(it) ? "on" : ""} onClick={() => toggle(it)}>
          <input type={multi ? "checkbox" : "radio"} readOnly checked={selected.includes(it)} />
          <span className="cand-text">{render ? render(it) : it}</span>
        </li>
      ))}
    </ul>
  );
}
