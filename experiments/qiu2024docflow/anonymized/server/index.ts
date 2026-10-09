import express from "express";
import path from "node:path";
import { embedTexts, extractPhrases, type ModelRole } from "./steps.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

// model_1 translate (r1 -> r4, r5 -> r7, r4 -> r8, r25 -> r26, r24 -> r27)
// model_2 translate (r19 -> r20, r29 -> r30)
app.post("/api/embed", async (req, res) => {
  try {
    const { role, texts, config } = req.body as { role: ModelRole; texts: string[]; config: any };
    if (role !== "model_1" && role !== "model_2") throw new Error("role must be model_1 or model_2");
    if (!Array.isArray(texts) || texts.some((t) => typeof t !== "string")) throw new Error("texts must be strings");
    const axes = Array.isArray(config?.axes) ? config.axes.map(String).map((s: string) => s.trim()).filter(Boolean) : [];
    const vectors = await embedTexts(role, texts, {
      axes,
      batchSize: Number(config?.batchSize) || 20,
      model: String(config?.model || (role === "model_1" ? "haiku" : "haiku")),
    });
    res.json({ vectors });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// model_2 extract (r9 + r17 + r18 -> r19, r28 -> r29)
app.post("/api/extract", async (req, res) => {
  try {
    const { texts, instruction, maxWords, model } = req.body as {
      texts: string[];
      instruction: string;
      maxWords: number;
      model?: string;
    };
    if (!Array.isArray(texts)) throw new Error("texts must be an array");
    const extractions = await extractPhrases(texts.map(String), {
      instruction: String(instruction ?? ""),
      maxWords: Number(maxWords) || 6,
      model: model || "sonnet",
    });
    res.json({ extractions });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(import.meta.dirname, "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
