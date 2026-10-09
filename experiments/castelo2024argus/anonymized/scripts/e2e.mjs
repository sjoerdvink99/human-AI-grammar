// End-to-end walk through processes 1-3 against a running server (default http://localhost:3001).
const base = process.argv[2] ?? "http://localhost:3001";
const post = async (p, body) => {
  const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(p + ": " + j.error);
  return j;
};
const fd = new FormData();
fd.append("question", "Did air pollution near the harbour get worse after the new ferry terminal opened in 2024?");
fd.append("text", "Residents of the Harbour district say the air has become dirtier since the ferry terminal opened in spring 2024. Diesel ferries dock every hour and lorries queue along Quay Street.");
const { session } = await (await fetch(base + "/api/interpret/start", { method: "POST", body: fd })).json();
let t = Date.now();
const { concepts } = await post("/api/interpret/extract", { session });
console.log("r3 concepts", Date.now() - t, "ms", concepts);
t = Date.now();
const { attributes } = await post("/api/interpret/attributes", { session, concepts });
console.log("r4 attributes", Date.now() - t, "ms", attributes);
t = Date.now();
const { topic } = await post("/api/interpret/topic", { session, concepts, attributes });
console.log("r5 topic", Date.now() - t, "ms", topic);
const { query } = await post("/api/query", { session, collection: "All", concepts, attributes, topic });
console.log("r8 query", query);
const { results } = await post("/api/search", { query, ranking: "relevance" });
console.log("r10 results", results.map((r) => `${r.id} ${r.score} — ${r.reasons.join("; ")}`));
const ds = await (await fetch(base + "/api/datasets/" + results[0].id)).json();
console.log("r13 dataset", ds.id, ds.rows.length, "rows");
