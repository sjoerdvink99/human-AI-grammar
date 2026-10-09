import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PipelineResult, ReferenceRatio, RatioSettings } from "../shared/types.ts";
import { generateDataset } from "./data.ts";
import { runProcess1 } from "./pipeline.ts";
import { buildContext, matchPools, runTuningRound, type Context } from "./recommend.ts";
import { runProcess3 } from "./group.ts";
import { modelLog } from "./model.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheFile = path.join(root, "data", "cache.json");

const { truth: _truth, ...dataset } = generateDataset();

type StepStatus = { step: string; status: "pending" | "running" | "done" | "error"; detail?: string };
const STEPS = ["tool_1 extract", "model_1 translate", "model_2 translate", "tool_1 compose", "tool_2 translate"];
let steps: StepStatus[] = STEPS.map((step) => ({ step, status: "pending" }));
let pipeline: PipelineResult | null = null;
let ctx: Context | null = null;
let running = false;
let fromCache = false;

if (fs.existsSync(cacheFile)) {
  try {
    pipeline = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    ctx = buildContext(dataset.attire_images, pipeline!);
    steps = STEPS.map((step) => ({ step, status: "done", detail: "cached" }));
    fromCache = true;
  } catch {
    pipeline = null;
  }
}

async function startProcess1() {
  if (running) return;
  running = true;
  fromCache = false;
  pipeline = null;
  ctx = null;
  steps = STEPS.map((step) => ({ step, status: "pending" }));
  try {
    pipeline = await runProcess1(dataset, (step, status, detail) => {
      const s = steps.find((x) => x.step === step)!;
      s.status = status;
      s.detail = detail;
    });
    ctx = buildContext(dataset.attire_images, pipeline);
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(pipeline));
  } catch (e) {
    console.error(e);
  } finally {
    running = false;
  }
}

const app = express();
app.use(express.json({ limit: "5mb" }));

const needCtx = (res: express.Response): Context | null => {
  if (!ctx) res.status(409).json({ error: "Run process 1 first" });
  return ctx;
};
const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) =>
  fn(req, res).catch((e) => res.status(500).json({ error: e instanceof Error ? e.message : String(e) }));

app.get("/api/dataset", (_req, res) => res.json(dataset));

app.get("/api/process1", (_req, res) => res.json({ running, fromCache, steps, result: pipeline }));
app.post("/api/process1/run", (_req, res) => {
  void startProcess1();
  res.json({ started: true });
});

// [tool_3 match]
app.post("/api/pools", (req, res) => {
  const c = needCtx(res);
  if (!c) return;
  try {
    res.json(matchPools(c, String(req.body.player_id), Number(req.body.pool_size) || 12));
  } catch (e) {
    res.status(400).json({ error: String(e) });
  }
});

// [tool_3 select] → [tool_3 compose] → [model_3 evaluate] → [tool_3 select] → [tool_4 evaluate]
app.post(
  "/api/tune",
  wrap(async (req, res) => {
    const c = needCtx(res);
    if (!c) return;
    const { player_id, ratio_settings, round } = req.body as { player_id: string; ratio_settings: RatioSettings; round: number };
    res.json(await runTuningRound(c, player_id, ratio_settings, round ?? 1));
  }),
);

// [model_4 assign] → [tool_3 execute] → [model_5 select] → [tool_4 evaluate]
app.post(
  "/api/group/run",
  wrap(async (req, res) => {
    const c = needCtx(res);
    if (!c) return;
    const { group, reference_ratios } = req.body as { group: string[]; reference_ratios: ReferenceRatio[] };
    res.json(await runProcess3(c, group, reference_ratios));
  }),
);

app.get("/api/model-log", (_req, res) => res.json(modelLog.slice(-50)));

const dist = path.join(root, "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
