import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callModel } from "./model.ts";
import { synthesizeSpeech } from "./tts.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));

// model_1 generate~
app.post("/api/generate", async (req, res) => {
  const { system, prompt, json } = req.body ?? {};
  if (typeof system !== "string" || typeof prompt !== "string") {
    return res.status(400).json({ error: "system and prompt are required strings" });
  }
  try {
    const out = await callModel({ role: "model_1", system, prompt, json: !!json });
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

// model_2 translate (text -> audio)
app.post("/api/tts", async (req, res) => {
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "text required" });
  try {
    const wav = await synthesizeSpeech(text.slice(0, 4000));
    res.setHeader("Content-Type", "audio/wav");
    res.send(wav);
  } catch (e) {
    res.status(501).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
