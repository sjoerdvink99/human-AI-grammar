import express from "express";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { DbEntry } from "../shared/types.ts";
import { MASK_GRID } from "../shared/types.ts";
import { normaliseModifier } from "../shared/prompt.ts";
import { renderThumbnail } from "../shared/thumbnail.ts";
import { extractModifierFrequencies, selectPopularModifiers } from "./tools/modifiers.ts";
import { matchEntries, matchModifiers } from "./tools/match.ts";
import { refinePrompt } from "./model/refine.ts";
import { generateImage } from "./model/generate.ts";
import { embedModifiers } from "./model/embed.ts";
import { inpaint } from "./model/inpaint.ts";

// diffusion_db_entries (bundled sample) and process 2, computed once at start-up.
const diffusionDbEntries: DbEntry[] = JSON.parse(readFileSync(new URL("./data/diffusiondb.json", import.meta.url), "utf8"));
const modifierFrequencies = extractModifierFrequencies(diffusionDbEntries); // tool_2 extract
const popularModifiers = selectPopularModifiers(modifierFrequencies); // tool_1 select

const app = express();
app.use(express.json({ limit: "5mb" }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: unknown) => {
      const msg = e instanceof z.ZodError ? `invalid request: ${e.message}` : e instanceof Error ? e.message : String(e);
      console.error(`[${req.path}]`, msg);
      res.status(e instanceof z.ZodError ? 400 : 502).json({ error: msg });
    });

// Process 2 output
app.get("/api/modifiers", (_req, res) => {
  res.json({ modifierFrequencies, popularModifiers });
});

// Process 1: model_1 modify
app.post("/api/refine", wrap(async (req, res) => {
  const { initialPrompt } = z.object({ initialPrompt: z.string().trim().min(1).max(1000) }).parse(req.body);
  res.json({ prompt: await refinePrompt(initialPrompt, popularModifiers) });
}));

// Processes 1, 5, 7: model_2 generate (optionally with attention_factors)
app.post("/api/generate", wrap(async (req, res) => {
  const { prompt, attentionFactors } = z
    .object({ prompt: z.string().trim().min(1).max(1000), attentionFactors: z.record(z.string(), z.number().min(0).max(3)).optional() })
    .parse(req.body);
  const factors = attentionFactors ? Object.fromEntries(Object.entries(attentionFactors).map(([k, v]) => [Number(k), v])) : undefined;
  res.json(await generateImage(prompt, factors));
}));

// Process 3: model_2 translate + tool_1 match
app.post("/api/modifiers/similar", wrap(async (req, res) => {
  const { selectedModifier } = z.object({ selectedModifier: z.string().trim().min(1).max(200) }).parse(req.body);
  const sel = normaliseModifier(selectedModifier);
  const embeddings = await embedModifiers([sel, ...popularModifiers]);
  const modifierEmbeddings = Object.fromEntries(popularModifiers.map((m) => [m, embeddings[m]]));
  res.json(matchModifiers(sel, embeddings[sel], modifierEmbeddings));
}));

// Process 4: tool_1 match over gallery entries
app.post("/api/examples", wrap(async (req, res) => {
  const { styleQueryModifiers } = z.object({ styleQueryModifiers: z.array(z.string().max(200)).max(20) }).parse(req.body);
  const matches = matchEntries(diffusionDbEntries, styleQueryModifiers);
  res.json({ examples: matches.map((e) => ({ ...e, thumbnail: renderThumbnail(e.prompt, e.seed) })) });
}));

// Process 8: model_3 modify
app.post("/api/inpaint", wrap(async (req, res) => {
  const { svg, mask, inpaintingPrompt } = z
    .object({
      svg: z.string().min(20).max(1_000_000),
      mask: z.array(z.array(z.boolean()).length(MASK_GRID)).length(MASK_GRID),
      inpaintingPrompt: z.string().trim().min(1).max(500),
    })
    .parse(req.body);
  res.json({ svg: await inpaint(svg, mask, inpaintingPrompt) });
}));

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile("index.html", { root: dist }));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
