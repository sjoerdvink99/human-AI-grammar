import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateViews, trainClassifier, trainViewModel } from "./models.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));

const wrap = (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try {
    res.json(await fn(req.body));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

// model_2 train  -> r5
app.post("/api/view-model/train", wrap((b) => trainViewModel(b)));
// model_2 evaluate -> r6*
app.post("/api/view-model/evaluate", wrap((b) => evaluateViews(b)));
// model_1 train -> r2
app.post("/api/classifier/train", wrap((b) => trainClassifier(b)));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
