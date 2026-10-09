import express from "express";
import path from "node:path";
import { generateAnswer } from "./model.ts";

const app = express();
app.use(express.json({ limit: "15mb" }));

// POST /api/answer  { snapshot: dataURL (snapshot_2), systemPrompt, question } -> { answer }
app.post("/api/answer", async (req, res) => {
  const { snapshot, systemPrompt, question } = req.body ?? {};
  const m = typeof snapshot === "string" && snapshot.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
  if (!m) return res.status(400).json({ error: "snapshot must be a JPEG or PNG data URL" });
  if (typeof question !== "string" || !question.trim()) return res.status(400).json({ error: "question is empty" });
  if (typeof systemPrompt !== "string" || !systemPrompt.trim()) return res.status(400).json({ error: "system prompt is empty" });
  try {
    const answer = await generateAnswer({
      snapshot: { mediaType: m[1] as "image/jpeg" | "image/png", data: Buffer.from(m[2], "base64") },
      systemPrompt: systemPrompt.trim(),
      question: question.trim().slice(0, 1000),
    });
    res.json({ answer });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: e instanceof Error ? e.message : "Model error" });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get("/{*any}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
