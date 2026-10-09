// End-to-end smoke test against a running server: runs every preset chain and the assistant flow
// through /api/step exactly as the UI does. Usage: npm run smoke (server must be running on :8787).
import { PRESETS, ASSISTANT_PROMPTS } from "../src/chain/presets";
import { buildRequest, coerce, getLayer, stepOrder, writeLayer } from "../src/chain/engine";
import type { Chain, Value } from "../src/chain/types";

const BASE = process.env.BASE || "http://localhost:8787";

async function call(body: unknown): Promise<Value> {
  const r = await fetch(`${BASE}/api/step`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j.output;
}

async function runChain(c: Chain) {
  for (const s of stepOrder(c)) {
    const t = Date.now();
    const out = await call(buildRequest(c, s));
    c = writeLayer(c, s.output, coerce(getLayer(c, s.output)!, out), "model");
    console.log(`  [model ${s.op}] ${s.name} (${((Date.now() - t) / 1000).toFixed(1)}s) →`, JSON.stringify(out).slice(0, 240));
  }
  return c;
}

const only = process.argv[2];
for (const p of PRESETS) {
  if (only && only !== p.id && only !== "assistant") continue;
  if (only === "assistant") break;
  console.log(`\n== ${p.id}`);
  await runChain(p.make());
}
if (!only || only === "assistant") {
  console.log("\n== assistant");
  for (const text of ["mtg w/ prof tmrw 3pm re thesis drft", "I wanted to ask whether"]) {
    const label = await call({ op: "assign", prompt: ASSISTANT_PROMPTS.assign, inputs: { entered_text: text }, outputKind: "label", labels: ["shorthand", "phrase"] });
    const opts = await call({ op: label === "shorthand" ? "expand" : "generate", prompt: label === "shorthand" ? ASSISTANT_PROMPTS.expand : ASSISTANT_PROMPTS.complete, inputs: { entered_text: text }, outputKind: "list" });
    console.log(`  "${text}" → ${label} →`, opts);
  }
}
