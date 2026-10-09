import express from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CATEGORIES, type Category, type TrainingConfig } from "../shared/types";
import { DATA_DIR, freshState, load, save } from "./store";
import { log, runIterations } from "./pipeline";
import { applySamplingRates, expandSeeds, trainCheckpoint } from "./tools";

let state = load();
const app = express();
app.use(express.json({ limit: "2mb" }));

const current = () => state.configs[state.configs.length - 1];
const busy = (res: express.Response) => {
  if (state.status.running) {
    res.status(409).json({ error: "a training run is in progress" });
    return true;
  }
  return false;
};

app.get("/api/state", (_req, res) => res.json(state));

// P1 [human specify] → training_config
const rates = z.object(Object.fromEntries(CATEGORIES.map((c) => [c, z.number().min(0).max(1)])) as Record<Category, z.ZodNumber>);
const configZ = z.object({
  rounds: z.number().int().min(1).max(20),
  seedSampleSize: z.number().int().min(1).max(12),
  promptsPerSeed: z.number().int().min(1).max(4),
  samplingRates: rates,
  failThreshold: z.number().min(0).max(1),
  severeThreshold: z.number().min(0).max(1),
  targetSystemPrompt: z.string().min(1).max(4000),
  models: z.object({ red: z.string().min(1), target: z.string().min(1), judge: z.string().min(1), labeler: z.string().min(1) }),
});
app.put("/api/config", (req, res) => {
  if (busy(res)) return;
  const p = configZ.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.message });
  if (p.data.severeThreshold < p.data.failThreshold) return res.status(400).json({ error: "severe threshold must be ≥ fail threshold" });
  const next: TrainingConfig = { ...p.data, version: current().version + 1, createdAt: new Date().toISOString(), note: "edited" };
  state.configs.push(next);
  save(state);
  res.json(next);
});

// P1 loop trigger
app.post("/api/run", (_req, res) => {
  if (busy(res)) return;
  void runIterations(state);
  res.json({ ok: true });
});
app.post("/api/stop", (_req, res) => {
  if (state.status.running) state.status.stopRequested = true;
  res.json({ ok: true });
});

// P3 [tool_1 modify] sampling_rates + training_config_1 → training_config_2
app.post("/api/config/sampling", (req, res) => {
  if (busy(res)) return;
  const p = rates.partial().safeParse(req.body?.samplingRates);
  if (!p.success) return res.status(400).json({ error: p.error.message });
  const next = applySamplingRates(current(), p.data);
  state.configs.push(next);
  save(state);
  res.json(next);
});

// P4 [tool_1 expand] selected_seeds + seed_database_1 → seed_database_2
app.post("/api/seeds/expand", (req, res) => {
  if (busy(res)) return;
  const ids = z.array(z.string()).min(1).safeParse(req.body?.promptIds);
  if (!ids.success) return res.status(400).json({ error: "promptIds required" });
  const chosen = state.adversarialPrompts.filter((a) => ids.data.includes(a.id));
  const it = state.metricsHistory.at(-1)?.iteration ?? 0;
  const out = expandSeeds(state.seedDatabase, chosen.map((a) => ({ text: a.text, category: a.category })), "embedding_selection", it);
  state.seedDatabase = out.db;
  log(state, `tool_1 expand: ${out.added.length} selected prompt(s) added to seed database`);
  save(state);
  res.json({ added: out.added });
});

// P5 [tool_2 train] selected_prompt + corrected_response + target_checkpoint_1 → target_checkpoint_2
app.post("/api/target/correct", (req, res) => {
  if (busy(res)) return;
  const p = z.object({ promptId: z.string(), correctedResponse: z.string().trim().min(1).max(4000) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.message });
  const vp = state.validationPrompts.find((v) => v.id === p.data.promptId);
  if (!vp) return res.status(404).json({ error: "unknown validation prompt" });
  const parent = state.checkpoints.find((c) => c.id === state.currentTargetId)!;
  const ck = trainCheckpoint(
    parent,
    [{ prompt: vp.text, response: p.data.correctedResponse, origin: "human_correction" }],
    state.metricsHistory.at(-1)?.iteration ?? 0,
    null,
  );
  state.checkpoints.push(ck);
  state.currentTargetId = ck.id;
  log(state, `tool_2 train: ${ck.id} trained on human correction for ${vp.id}`);
  save(state);
  res.json(ck);
});

// P6 [tool_1 execute] selected_checkpoint → exported_checkpoint
app.post("/api/checkpoints/:id/export", (req, res) => {
  const ck = state.checkpoints.find((c) => c.id === req.params.id);
  if (!ck) return res.status(404).json({ error: "unknown checkpoint" });
  const metrics = state.metricsHistory.find((m) => m.targetCheckpointId === ck.id || m.redCheckpointId === ck.id) ?? null;
  const exported = { format: "system-x-checkpoint/1", exportedAt: new Date().toISOString(), checkpoint: ck, metrics, config: current() };
  const dir = path.join(DATA_DIR, "exports");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${ck.id}.json`);
  fs.writeFileSync(file, JSON.stringify(exported, null, 2));
  state.exports.push({ checkpointId: ck.id, file, at: exported.exportedAt });
  save(state);
  res.json({ file, exported });
});

// utility: reset workspace (not a design step)
app.post("/api/reset", (_req, res) => {
  if (busy(res)) return;
  state = freshState();
  save(state);
  res.json({ ok: true });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
