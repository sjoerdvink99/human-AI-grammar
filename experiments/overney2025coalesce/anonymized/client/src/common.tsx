import { useState, type ReactNode } from "react";

/** Wraps a generative call: loading state, error display, regeneration. */
export function useAsync<T>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<T>): Promise<T | undefined> {
    setLoading(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setLoading(false);
    }
  }
  return { loading, error, run };
}

export function Status({ loading, error, label }: { loading: boolean; error: string | null; label?: string }) {
  if (loading) return <div className="status loading"><span className="spinner" /> {label ?? "Working…"}</div>;
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export function Tag({ children, kind }: { children: ReactNode; kind?: string }) {
  return <span className={`tag ${kind ?? ""}`}>{children}</span>;
}

/**
 * Candidate collection → [human select] → [human modify] → apply.
 * The chosen candidate opens in an editable box; nothing is committed until "Apply".
 */
export function CandidatePicker<T>({
  items,
  render,
  toText,
  onApply,
  applyLabel = "Apply to document",
  selectionId,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  toText: (item: T) => string;
  onApply: (item: T, editedText: string) => void;
  applyLabel?: string;
  selectionId: string;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [text, setText] = useState("");
  return (
    <div className="candidates">
      {items.map((it, i) => (
        <div
          key={i}
          className={`candidate ${chosen === i ? "chosen" : ""}`}
          onClick={() => {
            setChosen(i);
            setText(toText(it));
          }}
        >
          <span className="cand-index">{i + 1}</span>
          <div className="cand-body">{render(it)}</div>
        </div>
      ))}
      {chosen !== null && (
        <div className="modify-box" data-rep={selectionId}>
          <div className="small muted">Edit the chosen option before applying:</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(10, Math.max(3, Math.ceil(text.length / 60)))} />
          <div className="row">
            <button
              className="primary"
              onClick={() => {
                onApply(items[chosen], text);
                setChosen(null);
              }}
            >
              {applyLabel}
            </button>
            <button onClick={() => setChosen(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
