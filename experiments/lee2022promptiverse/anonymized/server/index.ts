import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assignRelations, extractConcepts } from "./steps";

const app = express();
app.use(express.json({ limit: "2mb" }));

// process 1: [model_1 extract]
app.post("/api/extract", async (req, res) => {
  const r1 = String(req.body?.r1 ?? "").trim();
  if (r1.length < 20) return res.status(400).json({ error: "Document is too short." });
  try {
    res.json(await extractConcepts(r1));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// process 3: [model_2 assign]
app.post("/api/assign", async (req, res) => {
  const { r1, source, target, referenceRelation } = req.body ?? {};
  if (!source || !target) return res.status(400).json({ error: "source and target are required" });
  try {
    res.json(await assignRelations({ r1: String(r1 ?? ""), source, target, referenceRelation }));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
