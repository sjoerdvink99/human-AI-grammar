import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ConceptKind, GenerateRequest, GenerationSource } from "../shared/types.ts";
import { expandConcept, suggestKeywordsAndTones } from "./model1.ts";
import { embedQuery } from "./model2.ts";
import { buildStyleKb, loadStyleKb, type StyleKb } from "./styleKb.ts";
import { DEFAULT_EXPLORER_STYLES, DEFAULT_GENERATION_STYLES } from "./styles.ts";
import { composeRequest, enqueue, getGallery, IMAGE_DIR, removeImages, retry } from "./tool1.ts";
import { matchStyles } from "./tool2.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use("/images", express.static(IMAGE_DIR, { setHeaders: (res) => res.setHeader("Content-Security-Policy", "script-src 'none'") }));

let kb: StyleKb | null = loadStyleKb();
let kbStatus: "ready" | "building" | "error" = kb ? "ready" : "building";
if (!kb) {
  buildStyleKb()
    .then((k) => ((kb = k), (kbStatus = "ready")))
    .catch((e) => (console.error("style KB build failed", e), (kbStatus = "error")));
}

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e: Error) => res.status(500).json({ error: e.message }));

const str = (v: unknown, max = 20_000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

app.get("/api/config", (_req, res) =>
  res.json({ defaultGenerationStyles: DEFAULT_GENERATION_STYLES, defaultExplorerStyles: DEFAULT_EXPLORER_STYLES, kbStatus }),
);

// Process 1
app.post("/api/suggest", wrap(async (req, res) => {
  const article = str(req.body.article);
  if (article.length < 40) return res.status(400).json({ error: "Paste the article text (at least a few sentences)." });
  res.json(await suggestKeywordsAndTones(article));
}));

// Processes 2 & 3
app.post("/api/expand", wrap(async (req, res) => {
  const kind = req.body.kind as ConceptKind;
  const term = str(req.body.term, 80);
  if (!term || (kind !== "keyword" && kind !== "tone")) return res.status(400).json({ error: "bad request" });
  res.json({ concepts: await expandConcept(kind, term) });
}));

// Processes 9 & 10
function requireKb(res: Response): StyleKb | null {
  if (!kb) res.status(503).json({ error: kbStatus === "building" ? "Style knowledge base is still being built…" : "Style knowledge base failed to build." });
  return kb;
}
app.post("/api/styles/search", wrap(async (req, res) => {
  const k = requireKb(res);
  if (!k) return;
  const query = str(req.body.query, 200);
  if (!query) return res.status(400).json({ error: "Enter a style description." });
  res.json({ matches: matchStyles(await embedQuery(query), k.styles, k.embeddings) });
}));
app.post("/api/styles/for-subject", wrap(async (req, res) => {
  const k = requireKb(res);
  if (!k) return;
  const subject = str(req.body.subject, 120);
  if (!subject) return res.status(400).json({ error: "Select a subject." });
  res.json({ matches: matchStyles(await embedQuery(subject), k.styles, k.embeddings) });
}));

// Processes 4–7, 11–16: tool_1 compose → model_3 generate (queued) → process 18 gallery
const SOURCES: GenerationSource[] = [
  "keyword", "tone", "keywordIcon", "toneIcon", "subjectStyle", "searchedStyle", "defaultStyle", "customSubject", "customPrompt", "headline",
];
app.post("/api/generate", wrap(async (req, res) => {
  const body = req.body as GenerateRequest;
  if (!SOURCES.includes(body.source) || !Array.isArray(body.subjects)) return res.status(400).json({ error: "bad request" });
  try {
    const prompts = composeRequest({
      source: body.source,
      subjects: body.subjects.map((s) => str(s, 1000)),
      styles: Array.isArray(body.styles) ? body.styles.map((s) => str(s, 100)) : undefined,
    });
    if (prompts.length > 60) return res.status(400).json({ error: "Too many images in one request (max 60)." });
    res.json({ items: enqueue(prompts) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
}));

// Process 18 view, 19 curate
app.get("/api/gallery", (_req, res) => res.json({ items: getGallery() }));
app.post("/api/gallery/:id/retry", (req, res) => {
  const item = retry(req.params.id);
  item ? res.json(item) : res.status(404).json({ error: "not found" });
});
app.delete("/api/gallery", (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.filter((x: unknown) => typeof x === "string") : [];
  res.json({ items: removeImages(ids) });
});

// Serve the built frontend in production.
const dist = join(import.meta.dirname, "..", "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/images).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
