// Smoke test for process 2's model step through the running server.
import { SAMPLE_CODE } from "../src/sample";
const port = process.env.PORT ?? "3001";
(async () => {
  const r = await fetch(`http://localhost:${port}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ flowchart: { title: "", nodes: [], edges: [] }, code: SAMPLE_CODE, complexity: "moderate", config: { candidateCount: 2, detail: "standard", direction: "TB", focus: "" } }),
  });
  const j: any = await r.json();
  console.log(r.status, j.error ?? "", j.scores, j.warnings, j.candidates?.map((c: any) => `${c.title} ${c.nodes.length}n/${c.edges.length}e`));
  console.log(JSON.stringify(j.candidates?.[0]?.nodes?.slice(0, 3)));
})();
