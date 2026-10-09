import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assignLabel, labelExample, refineRule } from "./models";

const app = express();
app.use(express.json({ limit: "5mb" }));

const wrap =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    const t0 = Date.now();
    try {
      const out = await fn(req.body);
      console.log(`${req.path} ok ${Date.now() - t0}ms`);
      res.json(out);
    } catch (e) {
      console.error(`${req.path} failed`, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };

app.post("/api/label", wrap((b) => labelExample(b)));
app.post("/api/assign", wrap((b) => assignLabel(b)));
app.post("/api/refine", wrap((b) => refineRule(b)));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
