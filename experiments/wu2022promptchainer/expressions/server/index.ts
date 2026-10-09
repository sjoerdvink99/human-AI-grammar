import express from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callModel, type ModelRole } from "./model.js";
import { youtubeSearch } from "./youtube.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

// [model_* op] — every model step in the app goes through here.
app.post("/api/model", async (req, res) => {
  const { role, system, prompt } = req.body ?? {};
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json({ error: "prompt is required" });
  }
  const r: ModelRole = role === "model_2" ? "model_2" : "model_1";
  try {
    res.json(await callModel({ role: r, system, prompt }));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// [tool_3 execute] — YouTube search on a youtube_query record.
app.post("/api/youtube", async (req, res) => {
  const { q, maxResults } = req.body ?? {};
  if (typeof q !== "string" || !q.trim()) return res.status(400).json({ error: "q is required" });
  try {
    res.json(await youtubeSearch(q, Number(maxResults) || 1));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

const dist = join(process.cwd(), "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
