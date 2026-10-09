import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL_CHOICES, type ModelChoice } from "./model.js";
import { predictBlanks, type PromptIn } from "./predict.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

app.post("/api/predict", async (req, res) => {
  const { prompts, model, topK } = req.body ?? {};
  if (!Array.isArray(prompts) || prompts.length === 0) return res.status(400).json({ error: "No prompts" });
  if (prompts.length > 200) return res.status(400).json({ error: "At most 200 prompts per run" });
  if (!MODEL_CHOICES.includes(model)) return res.status(400).json({ error: "Unknown model" });
  const k = Math.max(1, Math.min(25, Number(topK) || 10));
  for (const p of prompts as PromptIn[]) {
    if (typeof p?.text !== "string" || !p.text.includes("[BLANK]"))
      return res.status(400).json({ error: `Prompt must contain [BLANK]: ${p?.text}` });
  }
  try {
    const t0 = Date.now();
    const predictions = await predictBlanks(prompts, model as ModelChoice, k);
    res.json({ predictions, ms: Date.now() - t0 });
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message ?? e) });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
