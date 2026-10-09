import { useCallback, useEffect, useRef, useState } from "react";
import type { Chain, Step, StepStatus } from "./types";
import { buildRequest, callStep, coerce, fromStep, getLayer, stepOrder, writeLayer, downstreamOfLayer } from "./engine";
import { PRESETS } from "./presets";

const KEY = (id: string) => `systemx:chain:${id}`;

export function loadChain(id: string): Chain {
  const raw = localStorage.getItem(KEY(id));
  if (raw) {
    try { return JSON.parse(raw) as Chain; } catch { /* ignore */ }
  }
  return PRESETS.find((p) => p.id === id)!.make();
}

/** Holds one chain (e.g. review_chain), persists it, and runs its steps against the model. */
export function useChain(presetId: string) {
  const [chain, setChainState] = useState<Chain>(() => loadChain(presetId));
  const ref = useRef(chain);
  const [status, setStatus] = useState<Record<string, StepStatus>>({});
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const c = loadChain(presetId);
    ref.current = c;
    setChainState(c);
    setStatus({});
  }, [presetId]);

  const setChain = useCallback((next: Chain | ((c: Chain) => Chain)) => {
    const c = typeof next === "function" ? next(ref.current) : next;
    ref.current = c;
    setChainState(c);
    localStorage.setItem(KEY(c.id), JSON.stringify(c));
  }, []);

  const runSteps = useCallback(async (steps: Step[]) => {
    if (!steps.length) return;
    setBusy(true);
    abort.current = new AbortController();
    try {
      for (const s0 of steps) {
        const s = ref.current.steps.find((x) => x.id === s0.id);
        if (!s) continue;
        setStatus((st) => ({ ...st, [s.id]: { state: "running" } }));
        try {
          const body = buildRequest(ref.current, s);
          const { output, ms } = await callStep(body, abort.current.signal);
          const out = getLayer(ref.current, s.output);
          if (!out) throw new Error(`Output layer "${s.output}" is missing`);
          setChain((c) => writeLayer(c, s.output, coerce(out, output), "model", s.prompts.length));
          setStatus((st) => ({ ...st, [s.id]: { state: "done", ms } }));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          setStatus((st) => ({ ...st, [s.id]: { state: "error", error: msg } }));
          break;
        }
      }
    } finally {
      setBusy(false);
    }
  }, [setChain]);

  return {
    chain, setChain, status, busy,
    runAll: () => runSteps(stepOrder(ref.current)),
    runStep: (id: string) => runSteps(ref.current.steps.filter((s) => s.id === id)),
    runFrom: (id: string) => runSteps(fromStep(ref.current, id)),
    runDownstream: (layerId: string) => runSteps(downstreamOfLayer(ref.current, layerId)),
    cancel: () => abort.current?.abort(),
    reset: () => {
      localStorage.removeItem(KEY(presetId));
      const c = PRESETS.find((p) => p.id === presetId)!.make();
      ref.current = c;
      setChainState(c);
      setStatus({});
    },
  };
}
