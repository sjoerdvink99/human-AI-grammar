import express, { type Request, type Response } from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { state } from "./state.ts";
import { embedding, groupInterpretation, metapathSummary } from "./views.ts";
import { GENES } from "./data/dataset.ts";
import { RELATIONS } from "./pipeline/modify.ts";

const app = express();
app.use(express.json());

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};
const ver = (req: Request) => state.version(Number(req.params.v));

app.get("/api/state", wrap(() => state.summary()));
app.post("/api/pipeline/run", wrap(() => {
  state.runProcess1().catch((e) => console.error("process 1 failed:", e.message));
  return { started: true };
}));

app.get("/api/nodes", wrap(() => {
  const kg = state.knowledgeGraphs.get(1);
  return kg ? kg.nodes : [];
}));
app.get("/api/genes", wrap(() =>
  GENES.map(([gene, pathways, processes, diseases, description]) => ({
    gene, pathways, processes, diseases, description,
    descriptionFeatures: state.geneFeatures.find((f) => f.gene === gene)?.description ?? [],
  }))));
app.get("/api/relations", wrap(() => RELATIONS));

app.get("/api/versions/:v/predictions", wrap((req) => ver(req).predictions));
app.get("/api/versions/:v/paths", wrap((req) => {
  const { a, b } = req.query as { a: string; b: string };
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  return ver(req).interpretivePaths.filter((p) => p.pair.join("|") === key);
}));
app.get("/api/versions/:v/top-paths", wrap((req) => {
  const mv = ver(req);
  const limit = Number(req.query.limit ?? 25);
  const top = new Set(mv.predictions.filter((p) => !p.known).slice(0, limit).map((p) => `${p.geneA}|${p.geneB}`));
  return mv.interpretivePaths.filter((p) => top.has(p.pair.join("|")) && p.importance > 0).sort((a, b) => b.importance - a.importance).slice(0, 60);
}));
app.get("/api/versions/:v/metapaths", wrap((req) => {
  const m = ver(req).trainedModel;
  return m.metapaths.map((metapath, i) => ({ metapath, weight: m.weights[i], excluded: m.excludedMetapaths.includes(metapath) }))
    .sort((a, b) => b.weight - a.weight);
}));
app.get("/api/versions/:v/metapath-summary", wrap((req) => metapathSummary(ver(req), String(req.query.metapath))));
app.get("/api/versions/:v/embedding", wrap((req) => embedding(state.geneFeatures, ver(req))));
app.post("/api/versions/:v/group", wrap((req) => {
  const genes = (req.body?.genes ?? []) as string[];
  if (!Array.isArray(genes) || !genes.length) throw new Error("Select at least one gene");
  return groupInterpretation(ver(req), genes);
}));

app.post("/api/refine", wrap((req) => state.refine(req.body.strategy, req.body.operationNote)));
app.post("/api/rounds/:id/decision", wrap((req) => {
  const d = req.body?.decision;
  if (d !== "adopted" && d !== "reverted") throw new Error("decision must be adopted or reverted");
  return state.decide(Number(req.params.id), d);
}));

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  // Process 1 starts automatically on launch.
  state.runProcess1().catch((e) => console.error("process 1 failed:", e.message));
});
