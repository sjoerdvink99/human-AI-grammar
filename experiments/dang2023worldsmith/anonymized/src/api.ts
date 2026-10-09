import { useCallback, useRef, useState } from 'react';
import type { ModelRequest, ModelResponse, Visual } from '../shared/types.ts';

export async function runModel(request: ModelRequest, variant: number, signal?: AbortSignal): Promise<Visual> {
  const res = await fetch('/api/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request, variant }),
    signal,
  });
  const data = (await res.json()) as ModelResponse;
  if (!res.ok || !data.visual) throw new Error(data.error || `HTTP ${res.status}`);
  return data.visual;
}

export type Slot = { status: 'loading' } | { status: 'done'; visual: Visual } | { status: 'error'; error: string };

/**
 * Runs a generative collection (`~` + `*`): one model call per slot in parallel.
 * Slots fill in as they arrive; resolves with all successful visuals.
 */
export function useCollection() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(false);
  const lastReq = useRef<ModelRequest | null>(null);

  const run = useCallback(async (request: ModelRequest, n: number): Promise<Visual[]> => {
    lastReq.current = request;
    setBusy(true);
    setSlots(Array.from({ length: n }, () => ({ status: 'loading' })));
    const results = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        runModel(request, i)
          .then((visual) => {
            setSlots((s) => s.map((x, j) => (j === i ? { status: 'done', visual } : x)));
            return visual;
          })
          .catch((e: Error) => {
            setSlots((s) => s.map((x, j) => (j === i ? { status: 'error', error: e.message } : x)));
            return null;
          }),
      ),
    );
    setBusy(false);
    return results.filter((v): v is Visual => !!v);
  }, []);

  const clear = useCallback(() => setSlots([]), []);
  return { slots, busy, run, clear, setSlots };
}
