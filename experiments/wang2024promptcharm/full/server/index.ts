import express from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tool2MineNgrams, selectPopularModifiers } from "./tool2";
import { matchExamples, matchSimilarDissimilar } from "./tool1";
import { model1OptimizePrompt, model2Generate, model2EmbedBatch, model3Inpaint } from "./models";
import {
  diffusionDbEntries, listVersions, recordVersion, clearVersions,
  getEmbedding, putEmbeddings, getExampleImage, putExampleImage,
} from "./store";
import type { MaskDab, VersionRecord } from "../shared/types";

const app = express();
app.use(express.json({ limit: "20mb" }));

// ------------------------------------------------------------ Process 2: mine popular modifiers (at startup)
const modifierFrequencies = tool2MineNgrams(diffusionDbEntries); // tool_2 extract
const popularModifiers = selectPopularModifiers(modifierFrequencies); // tool_1 select
console.log(`process 2: ${diffusionDbEntries.length} DiffusionDB entries -> ${popularModifiers.length} popular modifiers`);

app.get("/api/modifiers", (_req, res) => {
  res.json({ popularModifiers, modifierFrequencies: modifierFrequencies.slice(0, 200) });
});

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });

const str = (v: unknown, name: string, max = 2000) => {
  if (typeof v !== "string") throw new Error(`${name} must be a string`);
  if (v.length > max) throw new Error(`${name} is too long`);
  return v;
};

// ------------------------------------------------------------ Process 1: model_1 modify~
app.post("/api/optimize", wrap(async (req, res) => {
  const initialPrompt = str(req.body.initialPrompt, "initialPrompt").trim();
  if (!initialPrompt) throw new Error("describe the image first");
  res.json({ prompt: await model1OptimizePrompt(initialPrompt) });
}));

// ------------------------------------------------------------ Processes 1, 5, 7: model_2 generate~
app.post("/api/generate", wrap(async (req, res) => {
  const prompt = str(req.body.prompt, "prompt").trim();
  const factors: Record<number, number> = {};
  for (const [k, v] of Object.entries(req.body.factors ?? {})) {
    const f = Number(v);
    if (Number.isFinite(f)) factors[Number(k)] = Math.min(3, Math.max(0, f));
  }
  res.json(await model2Generate(prompt, factors));
}));

// ------------------------------------------------------------ Process 3: model_2 translate + tool_1 match
let popularEmbeddingJob: Promise<void> | null = null;
async function ensureEmbeddings(mods: string[]) {
  const missing = mods.filter((m) => !getEmbedding(m));
  if (!missing.length) return;
  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += 30) batches.push(missing.slice(i, i + 30));
  const results = await Promise.all(batches.map((b) => model2EmbedBatch(b)));
  for (const r of results) putEmbeddings(r);
}

app.post("/api/replace-suggestions", wrap(async (req, res) => {
  const selected = str(req.body.selectedModifier, "selectedModifier", 200).trim();
  if (!selected) throw new Error("select a modifier first");
  popularEmbeddingJob ??= ensureEmbeddings(popularModifiers).finally(() => (popularEmbeddingJob = null));
  await Promise.all([popularEmbeddingJob, ensureEmbeddings([selected])]);
  const selectedEmbedding = getEmbedding(selected);
  if (!selectedEmbedding) throw new Error("model_2 could not embed the selected modifier");
  const modifierEmbeddings: Record<string, number[]> = {};
  for (const m of popularModifiers) {
    const e = getEmbedding(m);
    if (e) modifierEmbeddings[m] = e;
  }
  res.json({ selectedModifier: selected, selectedEmbedding, ...matchSimilarDissimilar(selected, selectedEmbedding, modifierEmbeddings) });
}));

// ------------------------------------------------------------ Process 4: tool_1 match over DiffusionDB
app.post("/api/examples", (req, res) => {
  const query = Array.isArray(req.body.styleQueryModifiers) ? req.body.styleQueryModifiers.map(String) : [];
  res.json({ examples: matchExamples(diffusionDbEntries, query).map((e) => ({ ...e, hasImage: !!getExampleImage(e.id) })) });
});

const exampleJobs = new Map<string, Promise<string>>();
app.get("/api/examples/:id/image", wrap(async (req, res) => {
  const id = String(req.params.id);
  const entry = diffusionDbEntries.find((e) => e.id === id);
  if (!entry) return res.status(404).json({ error: "unknown entry" });
  let svg = getExampleImage(id);
  if (!svg) {
    if (!exampleJobs.has(id)) {
      exampleJobs.set(id, model2Generate(entry.prompt).then((o) => {
        putExampleImage(id, o.svg);
        return o.svg;
      }).finally(() => exampleJobs.delete(id)));
    }
    svg = await exampleJobs.get(id)!;
  }
  res.json({ svg });
}));

// ------------------------------------------------------------ Process 8: model_3 modify~
app.post("/api/inpaint", wrap(async (req, res) => {
  const svg = str(req.body.svg, "svg", 2_000_000);
  const inpaintingPrompt = str(req.body.inpaintingPrompt ?? "", "inpaintingPrompt", 500);
  const mask: MaskDab[] = (Array.isArray(req.body.mask) ? req.body.mask : [])
    .map((d: MaskDab) => ({ x: Number(d.x), y: Number(d.y), r: Number(d.r) }))
    .filter((d: MaskDab) => [d.x, d.y, d.r].every(Number.isFinite) && d.r > 0);
  res.json({ svg: await model3Inpaint(svg, mask, inpaintingPrompt) });
}));

// ------------------------------------------------------------ version_records (tool_1 compose / expand, process 9)
app.get("/api/versions", (_req, res) => res.json({ versions: listVersions() }));
app.post("/api/versions", (req, res) => {
  const v = req.body as Omit<VersionRecord, "id" | "index" | "createdAt">;
  if (typeof v.svg !== "string" || typeof v.prompt !== "string" || !v.kind) {
    return res.status(400).json({ error: "invalid version record" });
  }
  res.json(recordVersion(v));
});
app.delete("/api/versions", (_req, res) => {
  clearVersions();
  res.json({ ok: true });
});

// ------------------------------------------------------------ static build
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
