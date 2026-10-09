import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPrediction } from "./predict";
import { MODEL_CHOICES, type Codebook, type Dataset, type JobStatus, type ModelChoice } from "../shared/types";

const MAX_ROWS = 300;
const app = express();
app.use(express.json({ limit: "10mb" }));

const jobs = new Map<string, JobStatus>();

app.post("/api/predict", (req, res) => {
  const { dataset, model, codebook } = req.body as { dataset: Dataset; model: ModelChoice; codebook: Codebook };
  // Validate r1, r2, r3 before starting.
  if (!dataset?.rows?.length) return res.status(400).json({ error: "The dataset has no rows." });
  if (dataset.rows.length > MAX_ROWS) return res.status(400).json({ error: `At most ${MAX_ROWS} rows per run.` });
  if (!MODEL_CHOICES.includes(model)) return res.status(400).json({ error: "Unknown model." });
  if (!codebook?.textColumn || !dataset.columns.includes(codebook.textColumn))
    return res.status(400).json({ error: "Choose the column that holds the text." });
  const names = (codebook.labels ?? []).map((l) => l.name.trim()).filter(Boolean);
  if (names.length < 2) return res.status(400).json({ error: "The codebook needs at least two labels." });
  if (new Set(names).size !== names.length) return res.status(400).json({ error: "Label names must be unique." });
  const clean: Codebook = { ...codebook, labels: codebook.labels.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim() })) };

  const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const job: JobStatus = { id, total: dataset.rows.length, done: 0, finished: false };
  jobs.set(id, job);
  runPrediction(dataset, model, clean, (done) => (job.done = done))
    .then((run) => {
      job.run = run;
      job.finished = true;
    })
    .catch((e) => {
      job.error = String(e?.message ?? e);
      job.finished = true;
    });
  res.json({ id });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "No such job." });
  res.json(job);
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
