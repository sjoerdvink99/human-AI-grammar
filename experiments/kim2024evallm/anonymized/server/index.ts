import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { featurize, FEATURE_DIMENSIONS, generateOutput, judgeOutput, metaJudge, suggestCriteria } from "./operations";
import { MODELS, type ModelName } from "../shared/types";

const app = express();
app.use(express.json({ limit: "5mb" }));

const model = (m: unknown, fallback: ModelName): ModelName => (MODELS.includes(m as ModelName) ? (m as ModelName) : fallback);

const route = (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try { res.json(await fn(req.body)); }
  catch (e) { console.error(e); res.status(500).json({ error: e instanceof Error ? e.message : String(e) }); }
};

// model_1 generate
app.post("/api/generate", route(async (b) => ({ text: await generateOutput({ ...b.request, model: model(b.request?.model, "haiku") }) })));
// model_2 evaluate
app.post("/api/judge", route(async (b) => ({ evaluations: await judgeOutput(b.request, model(b.model, "haiku")) })));
// model_2 generate
app.post("/api/suggest-criteria", route(async (b) => ({ criteria: await suggestCriteria(b.request, model(b.model, "haiku")) })));
// model_3 translate
app.post("/api/featurize", route(async (b) => ({ vectors: await featurize(b.items ?? [], model(b.model, "haiku")), dimensions: FEATURE_DIMENSIONS })));
// model_4 evaluate
app.post("/api/meta-judge", route(async (b) => ({ verdicts: await metaJudge(b.spec, b.request, b.evaluations ?? [], model(b.model, "sonnet")) })));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
