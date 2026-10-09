import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { train, translate } from "./steps.ts";
import type { TrainRequest, TranslateRequest } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

app.post("/api/train", async (req, res) => {
  const body = req.body as TrainRequest;
  if (!body?.image || !body.region || !body.width || !body.height || !["initial", "refit", "refocus"].includes(body.mode)) {
    return res.status(400).json({ error: "invalid train request" });
  }
  if (body.mode !== "initial" && !body.params) return res.status(400).json({ error: "params required" });
  try {
    res.json({ params: await train(body) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

app.post("/api/translate", async (req, res) => {
  const body = req.body as TranslateRequest;
  if (!body?.params?.primitives || !body.region) return res.status(400).json({ error: "invalid translate request" });
  try {
    res.json(await translate(body));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
