import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { InputsSchema, RefineRequestSchema } from "../src/schema";
import { composeExplainer, generateCandidates, generateOverview, refineAnalogy } from "./model";

const app = express();
app.use(express.json({ limit: "1mb" }));

const route =
  <S extends z.ZodTypeAny>(schema: S, fn: (body: z.infer<S>) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
    }
    const t0 = Date.now();
    try {
      const out = await fn(parsed.data);
      console.log(`${req.path} ok in ${Date.now() - t0} ms`);
      res.json(out);
    } catch (e) {
      console.error(`${req.path} failed:`, (e as Error).message);
      res.status(502).json({ error: (e as Error).message });
    }
  };

app.post("/api/overview", route(InputsSchema, generateOverview));
app.post("/api/candidates", route(InputsSchema, (b) => generateCandidates(b).then((candidates) => ({ candidates }))));
app.post("/api/refine", route(RefineRequestSchema, refineAnalogy));
app.post(
  "/api/explainer",
  route(z.object({ overview: z.string().min(1), kept: z.array(z.string().min(1)).min(1) }), (b) =>
    composeExplainer(b.overview, b.kept),
  ),
);

const dist = resolve("dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(resolve(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`Analogy Studio API on http://localhost:${port}`));
