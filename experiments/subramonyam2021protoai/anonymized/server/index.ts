import express from "express";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { EvaluateJob, EvaluateRequest } from "../shared/types.ts";
import { TEMPLATES } from "./templates.ts";
import { evaluateRows, validateRequest } from "./evaluate.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

const jobs = new Map<string, EvaluateJob>();

// r1* — template collection
app.get("/api/templates", (_req, res) => res.json(TEMPLATES));

// [model evaluate] — start a job; client polls for progress
app.post("/api/evaluate", (req, res) => {
  const body = req.body as EvaluateRequest;
  const err = validateRequest(body);
  if (err) return res.status(400).json({ error: err });
  const job: EvaluateJob = { id: randomUUID(), status: "running", done: 0, total: body.dataset.rows.length, warnings: [] };
  jobs.set(job.id, job);
  evaluateRows(body, (done, total) => Object.assign(job, { done, total }), job.warnings)
    .then((result) => Object.assign(job, { status: "done", result }))
    .catch((e) => Object.assign(job, { status: "error", error: (e as Error).message }));
  res.json({ id: job.id });
});

app.get("/api/evaluate/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  res.json(job);
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
