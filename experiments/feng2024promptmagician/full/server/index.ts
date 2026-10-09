import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import type { GenerationSettings } from "../shared/types";
import { runs, runPrivate, startRun, regenerateImage, analyze, GEN_DIR } from "./pipeline";
import { dbById, dbEmbeddingStatus, dbIdf, getDbEmbeddings, renderThumbnail } from "./diffusiondb";
import { encodeTexts } from "./model2Encode";
import { buildEvaluationTexts, rateImages } from "../shared/tools/evaluate";
import { providerInfo } from "./modelProvider";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/status", (_req, res) => res.json({ ...providerInfo(), dbEmbeddings: dbEmbeddingStatus }));
app.get("/api/idf", (_req, res) => res.json([...dbIdf.entries()]));

app.get("/api/runs", (_req, res) =>
  res.json(
    [...runs.values()]
      .sort((a, b) => a.round - b.round)
      .map(({ id, round, prompt, status, createdAt, generationSettings, generatedImages }) => ({
        id, round, prompt, status, createdAt, generationSettings, generatedImages,
      })),
  ),
);
app.get("/api/runs/:id", (req, res) => {
  const run = runs.get(req.params.id);
  run ? res.json(run) : res.status(404).json({ error: "run not found" });
});

// Process 1 entry: prompt_1 + generation_settings_1 + diffusiondb_1
app.post("/api/runs", (req, res) => {
  const prompt = String(req.body?.prompt ?? "").trim();
  const s = req.body?.generationSettings ?? {};
  const settings: GenerationSettings = {
    guidanceMin: clamp(Number(s.guidanceMin ?? 5), 1, 30),
    guidanceMax: clamp(Number(s.guidanceMax ?? 12), 1, 30),
    count: clamp(Math.round(Number(s.count ?? 4)), 1, 12),
  };
  if (!prompt) return res.status(400).json({ error: "prompt is required" });
  if (prompt.length > 600) return res.status(400).json({ error: "prompt too long (max 600 chars)" });
  res.json(startRun(prompt, settings));
});

app.post("/api/runs/:id/images/:imageId/regenerate", (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "run not found" });
  if (run.status === "running") return res.status(409).json({ error: "run is busy" });
  regenerateImage(run, req.params.imageId).catch((e) => { run.status = "error"; run.error = String(e.message ?? e); });
  res.json(run);
});

app.post("/api/runs/:id/reanalyze", (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "run not found" });
  if (run.status === "running") return res.status(409).json({ error: "run is busy" });
  analyze(run).catch((e) => { run.status = "error"; run.error = String(e.message ?? e); });
  res.json(run);
});

// Process 2: evaluation_keywords -> [tool compose] -> [model_2 translate] -> [tool evaluate]
app.post("/api/runs/:id/evaluate", async (req, res) => {
  const run = runs.get(req.params.id);
  const priv = runPrivate.get(req.params.id);
  if (!run || !priv) return res.status(404).json({ error: "run not found" });
  try {
    const { keywords, texts } = buildEvaluationTexts(String(req.body?.positive ?? ""), req.body?.negative ?? null);
    const [a, b] = await encodeTexts(texts);
    const ratings = rateImages(priv.imageFeatures, [a, b]);
    res.json({ id: `c${Date.now()}`, evaluationKeywords: [keywords[0], req.body?.negative?.trim() ? keywords[1] : null], evaluationTexts: texts, ratings });
  } catch (e) {
    res.status(400).json({ error: String((e as Error).message ?? e) });
  }
});

app.use("/media/generated", express.static(GEN_DIR, { maxAge: "1d" }));
app.get("/media/db/:id.svg", (req, res) => {
  const row = dbById.get(req.params.id);
  if (!row) return res.status(404).end();
  res.type("image/svg+xml").set("Cache-Control", "max-age=86400").send(renderThumbnail(row));
});

if (existsSync("dist")) {
  app.use(express.static("dist"));
  app.get(/^\/(?!api|media).*/, (_req, res) => res.sendFile(path.resolve("dist/index.html")));
}

function clamp(v: number, lo: number, hi: number) {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`, providerInfo());
  // database_image_embeddings: warm up (cached after the first run)
  getDbEmbeddings().then(() => console.log("database embeddings ready"), (e) => console.error("db embeddings failed:", e.message));
});
