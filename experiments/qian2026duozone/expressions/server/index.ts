import express from "express";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONSTRAINTS } from "../shared/catalog.js";
import type { InteractionLog, LayoutConstraints, Zone } from "../shared/types.js";
import { appendLogs, readLogs, resetLogs } from "./logs.js";
import { assignApps, recommendApps } from "./pipeline.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

const ACTIONS = new Set(["open", "focus", "close", "move", "accept", "reject"]);

app.get("/api/logs", (_req, res) => res.json(readLogs()));
app.post("/api/logs", (req, res) => {
  const entries: InteractionLog[] = (Array.isArray(req.body) ? req.body : [req.body]).filter(
    (e: InteractionLog) => e && typeof e.appId === "string" && ACTIONS.has(e.action),
  );
  appendLogs(entries.map((e) => ({ ...e, timestamp: e.timestamp ?? new Date().toISOString() })));
  res.json({ ok: true, count: entries.length });
});
app.post("/api/logs/reset", (_req, res) => res.json(resetLogs()));

const validZones = (z: unknown): z is Zone[] =>
  Array.isArray(z) && z.length > 0 && z.every((r: any) => typeof r.id === "string" && ["x", "y", "w", "h"].every((k) => typeof r[k] === "number"));

app.post("/api/recommend-apps", async (req, res) => {
  const { goal, zones, constraints } = req.body as { goal: string; zones: Zone[]; constraints?: LayoutConstraints };
  if (!goal?.trim()) return res.status(400).json({ error: "A goal is required" });
  if (!validZones(zones)) return res.status(400).json({ error: "At least one recommendation zone is required" });
  try {
    const recs = await recommendApps(goal.trim(), zones, readLogs(), { ...DEFAULT_CONSTRAINTS, ...constraints });
    res.json({ recommendations: recs });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

app.post("/api/assign", async (req, res) => {
  const { assignmentPrompt, zones, recommendations } = req.body;
  if (!assignmentPrompt || !validZones(zones) || !Array.isArray(recommendations))
    return res.status(400).json({ error: "assignmentPrompt, zones and recommendations are required" });
  try {
    res.json({ assignments: await assignApps(assignmentPrompt, zones, recommendations) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
