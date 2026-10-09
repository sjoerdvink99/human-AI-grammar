// tool_5 execute: widget_event + widget_callback_2 + chart_spec -> chart_spec' and/or data_transforms
import type { CallbackResult, ChartContext, ChartSpec, WidgetValues } from "../../../shared/types";

const TIMEOUT_MS = 1000;
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: CallbackResult) => void; reject: (e: Error) => void; timer: number }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./callbackWorker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (ev) => {
    const p = pending.get(ev.data.id);
    if (!p) return;
    pending.delete(ev.data.id);
    clearTimeout(p.timer);
    if (ev.data.error) p.reject(new Error(ev.data.error));
    else p.resolve(ev.data.result);
  };
  return worker;
}

export function runCallback(
  body: string,
  values: WidgetValues,
  spec: ChartSpec,
  ctx: { columns: ChartContext["columns"] },
): Promise<CallbackResult> {
  const w = getWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      // A runaway callback: kill the sandbox and start a fresh one next time.
      w.terminate();
      worker = null;
      for (const [, p] of pending) p.reject(new Error("Sandbox restarted."));
      pending.clear();
      reject(new Error(`Callback took longer than ${TIMEOUT_MS} ms.`));
    }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, body, values, spec: structuredClone(spec), ctx });
  });
}
