import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateBullets, generateGnnTitle, generateT5Title } from "./prompts.js";

const app = express();
app.use(express.json({ limit: "50mb" }));

const route = (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  const t0 = Date.now();
  try {
    const result = await fn(req.body);
    console.log(`${req.path} ok in ${Date.now() - t0}ms`);
    res.json({ result });
  } catch (e) {
    console.error(`${req.path} failed:`, e);
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
};

// model_1 generate~ -> gnn_title_1
app.post("/api/gnn-title", route((b) => generateGnnTitle(b)));
// model_2 generate~ -> t5_title_1
app.post("/api/t5-title", route((b) => generateT5Title(b)));
// model_3 generate~ -> bullet_points_1*
app.post("/api/bullets", route((b) => generateBullets(b)));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
