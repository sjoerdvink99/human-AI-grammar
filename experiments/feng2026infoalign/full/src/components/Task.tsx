// Explicit handling of generative steps (~): loading state, elapsed time, error with retry.
import { useEffect, useState } from 'react';

export interface TaskState {
  running: string | null;
  error: string | null;
}

export function useTask() {
  const [state, setState] = useState<TaskState>({ running: null, error: null });
  const run = async (label: string, fn: () => Promise<void>) => {
    setState({ running: label, error: null });
    try {
      await fn();
      setState({ running: null, error: null });
    } catch (e) {
      setState({ running: null, error: e instanceof Error ? e.message : String(e) });
    }
  };
  const step = (label: string) => setState((s) => ({ ...s, running: label }));
  return { ...state, run, step, clearError: () => setState((s) => ({ ...s, error: null })) };
}

export function TaskStatus({ task, onRetry }: { task: ReturnType<typeof useTask>; onRetry?: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!task.running) return;
    const start = Date.now();
    setElapsed(0);
    const t = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [task.running]);
  if (task.running)
    return (
      <div className="task running">
        <span className="spinner" /> {task.running}… <span className="muted">{elapsed}s</span>
      </div>
    );
  if (task.error)
    return (
      <div className="task error">
        ⚠ {task.error}
        {onRetry && <button className="small" onClick={onRetry}>Retry</button>}
        <button className="small ghost" onClick={task.clearError}>Dismiss</button>
      </div>
    );
  return null;
}
