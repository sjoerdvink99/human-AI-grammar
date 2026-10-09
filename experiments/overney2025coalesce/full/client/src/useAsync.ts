import { useCallback, useRef, useState } from "react";

/** Explicit handling of generative (~) steps: loading, error, and discarding stale responses. */
export function useAsync<A extends unknown[], T>(fn: (...args: A) => Promise<T>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const run = useCallback(
    async (...args: A): Promise<T | undefined> => {
      const my = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const out = await fn(...args);
        return my === seq.current ? out : undefined;
      } catch (e) {
        if (my === seq.current) setError((e as Error).message);
        return undefined;
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [fn]
  );
  const cancel = useCallback(() => {
    seq.current++;
    setLoading(false);
  }, []);
  return { run, loading, error, setError, cancel };
}
