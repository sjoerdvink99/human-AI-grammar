import express from "express";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyUtterances } from "./classify.ts";
import type { Project, SpeechCategory, Transcript } from "../shared/types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = process.env.DATA_DIR ?? join(root, "data");
const projectFile = join(dataDir, "project.json");
mkdirSync(dataDir, { recursive: true });

const app = express();
app.use(express.json({ limit: "25mb" }));

app.get("/api/project", (_req, res) => {
  if (!existsSync(projectFile)) return res.json(null);
  res.type("json").send(readFileSync(projectFile, "utf8"));
});

app.put("/api/project", (req, res) => {
  const project = req.body as Project;
  if (!project || !project.layout) return res.status(400).json({ error: "invalid project" });
  writeFileSync(projectFile, JSON.stringify(project));
  res.json({ ok: true });
});

app.post("/api/classify", async (req, res) => {
  const { transcripts, categories } = req.body as { transcripts: Transcript[]; categories: SpeechCategory[] };
  if (!Array.isArray(transcripts) || !Array.isArray(categories)) return res.status(400).json({ error: "bad request" });
  try {
    const labels = await classifyUtterances(transcripts, categories);
    res.json({ labels });
  } catch (e: any) {
    console.error("[classify]", e);
    res.status(502).json({ error: String(e?.message ?? e) });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = join(root, "dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
