import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  FrameworkSchema,
  LockedFieldsSchema,
  PaperGroupSchema,
  PaperSchema,
  PerspectiveSchema,
  RationaleStrategySchema,
  SlideSchema,
} from "../shared/types.ts";
import { fetchScholarProfile } from "./tools/scholar.ts";
import {
  assignPaperTopics,
  generateBottomUpPerspective,
  generateCandidatePerspectives,
  generateIllustration,
  generateRationale,
  regenerateUnlocked,
} from "./steps.ts";
import { embedTexts } from "./tools/embed.ts";
import { scoreCandidates, selectSparks, textsToEmbed } from "./tools/ranking.ts";
import { buildDeck, composePerspectiveSlide, composeRationaleSlide } from "./tools/slides.ts";
import { sanitizeSvg } from "./tools/svg.ts";

const app = express();
app.use(express.json({ limit: "10mb" }));

type Handler = (req: Request, res: Response) => Promise<unknown>;
const route = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const body = <T>(schema: z.ZodType<T>, req: Request): T => schema.parse(req.body);

// ── Process 1 ──
app.post(
  "/api/papers/fetch", // tool_1 execute
  route(async (req, res) => {
    const { scholarUrl } = body(z.object({ scholarUrl: z.string().min(1) }), req);
    res.json({ papers: await fetchScholarProfile(scholarUrl) });
  }),
);
app.post(
  "/api/papers/topics", // model_1 assign
  route(async (req, res) => {
    const { papers, intent } = body(z.object({ papers: z.array(PaperSchema).min(1), intent: z.string() }), req);
    res.json({ topics: await assignPaperTopics(papers, intent) });
  }),
);

// ── Process 2: model_1 generate~ → model_2 translate → tool_2 evaluate → tool_2 select (streamed stages) ──
app.post(
  "/api/topdown/explore",
  route(async (req, res) => {
    const { selectedPapers, intent, framework } = body(
      z.object({ selectedPapers: z.array(PaperSchema).min(2), intent: z.string(), framework: FrameworkSchema }),
      req,
    );
    res.setHeader("Content-Type", "application/x-ndjson");
    const send = (o: unknown) => res.write(JSON.stringify(o) + "\n");
    try {
      send({ stage: "generate", message: "Language model is drafting candidate perspectives…" });
      const candidates = await generateCandidatePerspectives(selectedPapers, intent, framework);
      send({ stage: "translate", message: `Embedding ${candidates.length} candidates and papers…` });
      const ids = selectedPapers.map((p) => p.id);
      const titles = Object.fromEntries(selectedPapers.map((p) => [p.id, p.title]));
      const emb = await embedTexts(textsToEmbed(candidates, ids, titles));
      send({ stage: "evaluate", message: "Scoring candidates…" });
      const scored = scoreCandidates(candidates, ids, emb);
      send({ stage: "select", message: "Selecting the four strongest, diverse perspectives…" });
      const sparks = selectSparks(scored, emb, 4);
      send({ stage: "done", sparks, candidateCount: candidates.length, embedding: { method: emb.method, axes: emb.axes } });
    } catch (e) {
      send({ stage: "error", message: (e as Error).message });
    }
    res.end();
  }),
);

// ── Processes 3 & 5: model_1 modify~ ──
app.post(
  "/api/perspective/regenerate",
  route(async (req, res) => {
    const { perspective, locked } = body(z.object({ perspective: PerspectiveSchema, locked: LockedFieldsSchema }), req);
    res.json({ perspective: await regenerateUnlocked(perspective, locked) });
  }),
);

// ── Process 4: model_1 generate~ ──
app.post(
  "/api/bottomup/generate",
  route(async (req, res) => {
    const { selectedPapers, intent, framework, grouping } = body(
      z.object({
        selectedPapers: z.array(PaperSchema).min(1),
        intent: z.string(),
        framework: FrameworkSchema,
        grouping: z.array(PaperGroupSchema),
      }),
      req,
    );
    res.json({ perspective: await generateBottomUpPerspective(selectedPapers, intent, framework, grouping) });
  }),
);

// ── Processes 6 & 7: model_3 generate~, tool_3 compose ──
app.post(
  "/api/illustration",
  route(async (req, res) => {
    const { perspective } = body(z.object({ perspective: PerspectiveSchema }), req);
    res.json({ svg: await generateIllustration(perspective) });
  }),
);
app.post(
  "/api/slides/perspective",
  route(async (req, res) => {
    const { perspective, illustrationSvg } = body(
      z.object({ perspective: PerspectiveSchema, illustrationSvg: z.string().optional() }),
      req,
    );
    res.json({ slide: composePerspectiveSlide(perspective, illustrationSvg ? sanitizeSvg(illustrationSvg) : undefined) });
  }),
);

// ── Process 8: model_1 generate~, tool_3 compose ──
app.post(
  "/api/rationale",
  route(async (req, res) => {
    const { perspective, strategy } = body(z.object({ perspective: PerspectiveSchema, strategy: RationaleStrategySchema }), req);
    res.json(await generateRationale(perspective, strategy));
  }),
);
app.post(
  "/api/slides/rationale",
  route(async (req, res) => {
    const { title, narration } = body(z.object({ title: z.string(), narration: z.string().min(1) }), req);
    res.json({ slide: composeRationaleSlide(title, narration) });
  }),
);

// ── Process 9: tool_3 compose ──
app.post(
  "/api/export",
  route(async (req, res) => {
    const { slides } = body(z.object({ slides: z.array(SlideSchema).min(1) }), req);
    const buf = await buildDeck(slides);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    res.setHeader("Content-Disposition", 'attachment; filename="research-narrative.pptx"');
    res.send(buf);
  }),
);

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof z.ZodError ? `Invalid request: ${err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` : (err as Error).message;
  console.error("[api]", message);
  res.status(err instanceof z.ZodError ? 400 : 500).json({ error: message });
});

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
