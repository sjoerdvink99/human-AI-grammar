import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateFlowcharts } from "./generate";
import { FlowchartSchema, GenConfigSchema, COMPLEXITY_TIERS } from "../src/shared/types";
import { z } from "zod";

const app = express();
app.use(express.json({ limit: "2mb" }));

const GenerateRequestSchema = z.object({
  flowchart: FlowchartSchema,
  code: z.string().min(1).max(60_000),
  complexity: z.enum(COMPLEXITY_TIERS),
  config: GenConfigSchema,
});

app.post("/api/generate", async (req, res) => {
  const parsed = GenerateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    return;
  }
  try {
    const t0 = Date.now();
    const out = await generateFlowcharts(parsed.data);
    console.log(`[generate] ${out.candidates.length} candidates in ${Date.now() - t0}ms`);
    res.json(out);
  } catch (e) {
    console.error("[generate]", e);
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
