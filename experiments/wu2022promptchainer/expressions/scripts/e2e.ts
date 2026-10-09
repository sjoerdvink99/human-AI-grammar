// End-to-end check: runs example chains through the engine against the running server (real model).
// Usage: npm run server  (in another shell), then: npx tsx scripts/e2e.ts [presetId...]
import { executeChain, runDownstream, chainOutputOf } from "../src/engine/execute";
import type { Hooks } from "../src/engine/steps";
import { PRESETS } from "../src/presets";

const BASE = process.env.BASE ?? "http://localhost:8787";
const post = async (path: string, body: unknown) => {
  const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const hooks: Hooks = {
  model: async (req) => (await post("/api/model", req)).text,
  youtube: (q, n) => post("/api/youtube", { q, maxResults: n }),
  humanSelect: async (_id, items) => {
    console.log(`  [human select] ${items.length} options; picking #1`);
    return items[0];
  },
};

const ids = process.argv.slice(2);
for (const p of PRESETS.filter((p) => !ids.length || ids.includes(p.id))) {
  console.log(`\n=== P${p.process} ${p.title}\ninput: ${p.sampleInput}`);
  const t0 = Date.now();
  const trace = await executeChain(p.chain, {
    chainInput: p.sampleInput,
    hooks,
    onStep: (s) => s.status !== "running" && s.status !== "waiting" && console.log(`  ${s.label}: ${s.status}${s.error ? " — " + s.error : ""}`),
  });
  console.log("output:", JSON.stringify(chainOutputOf(p.chain, trace), null, 2), `(${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  if (p.id === "review-ad") {
    const t2 = await runDownstream(p.chain, trace, "cls", { label: "negative" }, { chainInput: p.sampleInput, hooks, onStep: () => {} });
    console.log("P5 downstream (label edited to negative):", JSON.stringify(chainOutputOf(p.chain, t2)));
  }
}
