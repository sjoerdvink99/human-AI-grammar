import express from "express";
import fs from "node:fs";
import path from "node:path";
import { trainVae } from "./train.ts";
import { generateHeightfield } from "./generate.ts";
import { DEFAULT_MODIFIED_VAE } from "../shared/modifiedVae.ts";
import type { VaeWeights } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));
const WEIGHTS_FILE = path.resolve("data/vae_weights.json");
const VAE_FILE = path.resolve("data/modified_vae.txt");

app.get("/api/modified-vae", (_req, res) => {
  res.json({ spec: fs.existsSync(VAE_FILE) ? fs.readFileSync(VAE_FILE, "utf8") : DEFAULT_MODIFIED_VAE });
});

app.get("/api/weights", (_req, res) => {
  res.json({ weights: fs.existsSync(WEIGHTS_FILE) ? (JSON.parse(fs.readFileSync(WEIGHTS_FILE, "utf8")) as VaeWeights) : null });
});

app.get("/api/training-set", (_req, res) => {
  const dir = path.resolve("public/training");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith("_texture.png")).map((f) => f.replace("_texture.png", "")) : [];
  res.json({ pairs: names.map((n) => ({ name: n, texture: `/training/${n}_texture.png`, height: `/training/${n}_height.png` })) });
});

// Process 1 — [model train]
app.post("/api/train", async (req, res) => {
  try {
    const { modifiedVae, pairs, epochs } = req.body;
    fs.mkdirSync(path.dirname(VAE_FILE), { recursive: true });
    fs.writeFileSync(VAE_FILE, modifiedVae);
    const weights = await trainVae(modifiedVae, pairs, Math.min(4, Math.max(1, Number(epochs) || 2)));
    fs.writeFileSync(WEIGHTS_FILE, JSON.stringify(weights, null, 2));
    res.json({ weights });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// Processes 2 and 3 — [model generate]~
app.post("/api/heightfield", async (req, res) => {
  try {
    res.json({ heightfield: await generateHeightfield(req.body) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.resolve("dist")));
}
const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
