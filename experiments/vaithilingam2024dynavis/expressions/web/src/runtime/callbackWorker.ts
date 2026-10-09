// Sandbox for tool_5 execute: runs a generated widget callback away from the page.
/// <reference lib="webworker" />
const g = self as any;
for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches"]) {
  try { g[k] = undefined; } catch { /* ignore */ }
}

self.onmessage = (ev: MessageEvent) => {
  const { id, body, values, spec, ctx } = ev.data;
  try {
    const fn = new Function("values", "spec", "ctx", `"use strict";\n${body}`);
    const result = fn(values, spec, ctx);
    // JSON round-trip: only plain data may leave the sandbox.
    postMessage({ id, result: JSON.parse(JSON.stringify(result ?? {})) });
  } catch (e) {
    postMessage({ id, error: (e as Error)?.message ?? String(e) });
  }
};
