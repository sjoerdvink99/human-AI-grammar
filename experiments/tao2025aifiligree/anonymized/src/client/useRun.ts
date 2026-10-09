import { useRef, useState } from 'react';

/** Runs one generative request at a time with loading, error and cancel state. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  async function run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setError(null);
    try {
      return await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
      return undefined;
    } finally {
      if (ctrl.current === c) setBusy(false);
    }
  }
  const cancel = () => {
    ctrl.current?.abort();
    setBusy(false);
  };
  return { busy, error, run, cancel, setError };
}
