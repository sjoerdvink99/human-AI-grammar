// Handles generative (~) output: per-candidate loading state, errors, retry and regeneration.
import { useCallback, useRef, useState } from 'react';
import { N_CANDIDATES, runModelOp } from './api.ts';
import type { ModelOp } from './shared/types.ts';

export interface Slot {
  status: 'loading' | 'done' | 'error';
  svg?: string;
  error?: string;
}

export interface Batch {
  id: number;
  op: ModelOp;
  label: string;
  input: Record<string, unknown>;
  slots: Slot[];
  /** opaque context the caller needs when a candidate is selected */
  meta?: Record<string, unknown>;
}

export function useCandidates() {
  const [batch, setBatch] = useState<Batch | null>(null);
  const seq = useRef(0);

  const runSlot = useCallback(async (id: number, op: ModelOp, input: Record<string, unknown>, k: number) => {
    try {
      const svg = await runModelOp(op, k, input);
      setBatch((b) => (b && b.id === id ? { ...b, slots: b.slots.map((s, i) => (i === k ? { status: 'done', svg } : s)) } : b));
      return svg;
    } catch (e) {
      const error = (e as Error).message;
      setBatch((b) => (b && b.id === id ? { ...b, slots: b.slots.map((s, i) => (i === k ? { status: 'error', error } : s)) } : b));
      return null;
    }
  }, []);

  /** Start a batch of N candidates. Resolves with the successful SVGs once all have settled. */
  const start = useCallback(
    async (op: ModelOp, label: string, input: Record<string, unknown>, meta?: Record<string, unknown>, n = N_CANDIDATES) => {
      const id = ++seq.current;
      setBatch({ id, op, label, input, meta, slots: Array.from({ length: n }, () => ({ status: 'loading' })) });
      const res = await Promise.all(Array.from({ length: n }, (_, k) => runSlot(id, op, input, k)));
      return { id, svgs: res.filter((s): s is string => !!s) };
    },
    [runSlot],
  );

  const retry = useCallback(
    (k: number) => {
      if (!batch) return;
      setBatch((b) => (b ? { ...b, slots: b.slots.map((s, i) => (i === k ? { status: 'loading' } : s)) } : b));
      return runSlot(batch.id, batch.op, batch.input, k);
    },
    [batch, runSlot],
  );

  const clear = useCallback(() => setBatch(null), []);
  const busy = !!batch?.slots.some((s) => s.status === 'loading');
  return { batch, start, retry, clear, busy };
}
