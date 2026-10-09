import express from "express";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { runProcess1 } from "./pipeline.ts";
import { embed } from "./models.ts";
import { composeCriteria } from "../src/shared/tools.ts";
import { DEFAULT_CONFIG, STYLES, type GenerationConfig, type PromptRow, type RunState } from "../src/shared/types.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const database: PromptRow[] = JSON.parse(readFileSync(path.join(root, "data/prompt_database.json"), "utf8"));

const app = express();
app.use(express.json({ limit: "20mb" }));

const runs = new Map<string, RunState>();
let round = 0;

// r3 — the prompt database
app.get("/api/database", (_req, res) => res.json(database));

// Process 1: start a run with r1 + r2 + r3
app.post("/api/runs", (req, res) => {
  const prompt = String(req.body?.prompt ?? "").trim();
  if (!prompt) return res.status(400).json({ error: "Prompt (r1) is required." });
  const c = req.body?.config ?? {};
  const config: GenerationConfig = {
    imageCount: clamp(Number(c.imageCount ?? DEFAULT_CONFIG.imageCount), 2, 24),
    modifiersPerVariant: clamp(Number(c.modifiersPerVariant ?? DEFAULT_CONFIG.modifiersPerVariant), 0, 4),
    style: STYLES.includes(c.style) ? c.style : DEFAULT_CONFIG.style,
    seed: Math.round(Number(c.seed ?? 1)) || 1,
  };
  const rows: PromptRow[] = Array.isArray(req.body?.database)
    ? req.body.database
        .filter((r: PromptRow) => r && typeof r.prompt === "string" && r.prompt.trim())
        .map((r: PromptRow, i: number) => ({
          id: String(r.id ?? `u${i}`),
          prompt: r.prompt,
          detail: clamp(Number(r.detail ?? 3), 1, 5),
          palette: String(r.palette ?? "any"),
        }))
    : database;
  const id = Math.random().toString(36).slice(2, 10);
  const state: RunState = { id, round: ++round, prompt, status: "selecting", message: "Starting", requests: [], images: [], failed: [] };
  runs.set(id, state);
  void runProcess1(state, prompt, config, rows);
  res.json({ id });
});

app.get("/api/runs/:id", (req, res) => {
  const s = runs.get(req.params.id);
  if (!s) return res.status(404).json({ error: "unknown run" });
  res.json(s);
});

// Process 2: r25* → [tool compose] r26* → [model_2 translate] r27*
app.post("/api/criteria", async (req, res) => {
  const criteria: string[] = Array.isArray(req.body?.criteria) ? req.body.criteria.map(String) : [];
  const queries = composeCriteria(criteria);
  if (queries.length === 0) return res.status(400).json({ error: "Enter at least one criterion." });
  try {
    const vectors = await embed(queries.map((q) => ({ kind: "text", content: q })));
    res.json({ queries, vectors });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

function clamp(x: number, lo: number, hi: number) {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : lo;
}

const dist = path.join(root, "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
