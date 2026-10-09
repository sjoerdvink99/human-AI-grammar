// Shared UI for generative (~) steps: loading state, step trace, error + retry.
import { useCallback, useState } from 'react';

export interface RunState { running: boolean; steps: string[]; error: string | null }

export function useRun() {
  const [state, setState] = useState<RunState>({ running: false, steps: [], error: null });
  const run = useCallback(async <T,>(fn: (step: (l: string) => void) => Promise<T>): Promise<T | undefined> => {
    setState({ running: true, steps: [], error: null });
    try {
      const r = await fn((l) => setState((s) => ({ ...s, steps: [...s.steps, l] })));
      setState((s) => ({ ...s, running: false }));
      return r;
    } catch (e) {
      setState((s) => ({ ...s, running: false, error: (e as Error).message }));
      return undefined;
    }
  }, []);
  return { ...state, run };
}

export function Progress({ r, onRetry }: { r: RunState; onRetry?: () => void }) {
  if (!r.steps.length && !r.error) return null;
  return (
    <div className="progress">
      <ol>
        {r.steps.map((s, i) => (
          <li key={i} className={i === r.steps.length - 1 && r.running ? 'active' : r.error && i === r.steps.length - 1 ? 'failed' : 'done'}>
            {i === r.steps.length - 1 && r.running ? <span className="spinner" /> : null} {s}
          </li>
        ))}
      </ol>
      {r.error && (
        <div className="error">
          {r.error} {onRetry && <button onClick={onRetry}>Retry</button>}
        </div>
      )}
    </div>
  );
}

export function Details({ details }: { details?: { objects: string[]; style: string[]; lighting: string; palette: string[] } }) {
  if (!details) return null;
  return (
    <div className="details">
      <div><b>Objects</b> {details.objects.map((o) => <span className="chip" key={o}>{o}</span>)}</div>
      <div><b>Style</b> {details.style.map((o) => <span className="chip" key={o}>{o}</span>)}</div>
      {details.lighting && <div><b>Lighting</b> {details.lighting}</div>}
      <div><b>Palette</b> {details.palette.map((o) => <span className="chip" key={o}>{o}</span>)}</div>
    </div>
  );
}
