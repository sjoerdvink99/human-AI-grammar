import express from "express";
import path from "node:path";
import fs from "node:fs";
import type { Example, PromptConfig } from "../shared/types";
import { runProcess1 } from "./process1";
import { runProcess2 } from "./process2";
import { runProcess5 } from "./process5";
import { executeSlice_tool3 } from "./process6";
import { executeMetric_tool3 } from "./process7";
import { getJobs, getState, isRunning, resetState, setState } from "./store";

const app = express();
app.use(express.json({ limit: "5mb" }));

app.get("/api/state", (_req, res) => res.json({ state: getState(), jobs: getJobs() }));

// Setup: edit r1 / r2
app.put("/api/inputs", (req, res) => {
  const { configs, examples } = req.body as { configs: PromptConfig[]; examples: Example[] };
  if (!Array.isArray(configs) || !Array.isArray(examples)) return res.status(400).json({ error: "configs and examples arrays required" });
  const ids = [...configs.map((c) => c.id), ...examples.map((e) => e.id)];
  if (new Set(ids).size !== ids.length) return res.status(400).json({ error: "ids must be unique" });
  if (configs.some((c) => !c.name?.trim() || !c.template?.trim())) return res.status(400).json({ error: "each config needs a name and a template" });
  if (examples.some((e) => !e.input?.trim())) return res.status(400).json({ error: "each example needs an input" });
  setState({ configs, examples });
  res.json({ ok: true });
});
app.post("/api/reset", (_req, res) => {
  resetState();
  res.json({ ok: true });
});

const start = (name: string, fn: () => Promise<void>) => (_req: express.Request, res: express.Response) => {
  if (isRunning(name)) return res.status(409).json({ error: `${name} already running` });
  void fn();
  res.json({ started: name });
};
app.post("/api/process1", start("process1", runProcess1));
app.post("/api/process2", start("process2", runProcess2));
app.post("/api/process5", (req, res) => {
  if (!getState().table.length) return res.status(400).json({ error: "run process 1 first" });
  return start("process5", runProcess5)(req, res);
});

// Process 6 [tool_3 execute]
app.post("/api/slices", (req, res) => {
  try {
    const s = getState();
    setState({ slices: executeSlice_tool3(req.body, s.table, s.slices, s.topics) });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.delete("/api/slices/:id", (req, res) => {
  setState({ slices: getState().slices.filter((s) => s.id !== req.params.id) });
  res.json({ ok: true });
});

// Process 7 [tool_3 execute]
app.post("/api/metrics", (req, res) => {
  try {
    setState({ metrics: executeMetric_tool3(req.body, getState().metrics) });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.delete("/api/metrics/:id", (req, res) => {
  setState({ metrics: getState().metrics.filter((m) => m.id !== req.params.id) });
  res.json({ ok: true });
});

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
