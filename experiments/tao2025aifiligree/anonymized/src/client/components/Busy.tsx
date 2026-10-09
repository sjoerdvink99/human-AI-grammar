import { useEffect, useState } from 'react';

/** Loading state for generative (~) steps, with elapsed time and cancel. */
export function Busy({ label, onCancel }: { label: string; onCancel?: () => void }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="busy">
      <span className="spinner" /> {label} — {t}s
      {onCancel && (
        <button className="link" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="error">{error}</div> : null;
}
