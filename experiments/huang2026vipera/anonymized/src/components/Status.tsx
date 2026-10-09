import { setError, useStore } from '../store';

/** Loading and error state for one pipeline key. */
export function Status({ k }: { k: string }) {
  const busy = useStore((s) => s.busy[k]);
  const error = useStore((s) => s.errors[k]);
  if (!busy && !error) return null;
  return (
    <div className={busy ? 'status' : 'status error'} role="status">
      {busy ? (
        <>
          <span className="spinner" /> {busy}
        </>
      ) : (
        <>
          {error}{' '}
          <button className="link" onClick={() => setError(k, null)}>
            dismiss
          </button>
        </>
      )}
    </div>
  );
}
