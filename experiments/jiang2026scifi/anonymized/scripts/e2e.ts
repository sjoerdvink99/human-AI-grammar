// End-to-end walkthrough of processes 2–4 against a running server (npm run start / dev).
import fs from "node:fs";
import Papa from "papaparse";
import { extractConceptSpec, matchDataEvidence, matchNodeContext } from "../src/shared/tools";
import type { ConceptMap, Dataset } from "../src/shared/types";

const base = process.env.BASE || "http://localhost:8787";
const post = async (p: string, body: unknown) => {
  const r = await fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};
const [header, ...rows] = Papa.parse<string[]>(fs.readFileSync("public/sample-employees.csv", "utf8").trim()).data;
const ds: Dataset = { name: "sample", columns: header, rows };
const map: ConceptMap = {
  rootId: "r",
  nodes: {
    r: { id: "r", label: "What drives employee attrition?", description: "", columns: [], parentId: null, childIds: ["w"], origin: "seed" },
    w: { id: "w", label: "Workload", description: "How much and how hard people work", columns: ["weekly_hours"], parentId: "r", childIds: [], origin: "human" },
  },
};

const ctx = matchNodeContext(map, "w");
const ev = matchDataEvidence(ctx, ds);
console.log("P2 r6 matched:", ev.matchedColumns.map((c) => c.name));
const req4 = { kind: "children", count: 3, note: "" };
const facets = await post("/api/p2/extract", { context: ctx, evidence: ev, request: req4 });
console.log("P2 r7:", facets.facets.map((f: any) => f.name));
const s8 = await post("/api/p2/generate", { facets, request: req4, context: ctx, columns: ds.columns });
console.log("P2 r8:", s8.map((s: any) => `${s.label} [${s.columns}]`));

const req9 = { kind: "siblings", count: 3, perspective: "organizational psychology" };
const k = await post("/api/p3/extract", { context: ctx, request: req9 });
const x = await post("/api/p3/expand", { terms: k, request: req9 });
const s12 = await post("/api/p3/generate", { terms: x, request: req9, context: ctx });
console.log("P3 r10:", k, "\nP3 r11:", x.length, "terms\nP3 r12:", s12.map((s: any) => s.label));

const spec = extractConceptSpec(map, "w", ds);
const req14 = { goal: "a 0-1 overwork score", outputType: "number", candidates: 2 };
const cands = await post("/api/p4/generate", { spec, request: req14 });
const evalr = await post("/api/p4/evaluate", { spec, request: req14, candidates: cands });
const exec = await post("/api/p4/execute", { code: cands[evalr.bestIndex].code, dataset: ds, request: req14 });
console.log("P4 r16:", cands.map((c: any) => c.title), "\nP4 r17:", JSON.stringify(evalr.scores.map((s: any) => [s.validity, s.fidelity])), "best", evalr.bestIndex);
console.log("P4 execute:", exec.ok, exec.summary, exec.error ?? "");
