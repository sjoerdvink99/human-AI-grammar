import { useCallback, useState } from 'react';

/** Loading / error state for a generative (~) step. */
export function useAsync<A extends unknown[]>(fn: (...args: A) => Promise<void>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A) => {
      setLoading(true);
      setError(null);
      try { await fn(...args); }
      catch (e) { setError((e as Error).message); }
      finally { setLoading(false); }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fn],
  );
  return { run, loading, error };
}
