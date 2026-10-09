import express from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fetchPapers } from "./scholar.ts";
import {
  assignTopics,
  embedTexts,
  generateBottomUp,
  generateCandidates,
  generateIllustration,
  generateRationale,
  refinePerspective,
  validatePerspective,
} from "./steps.ts";
import {
  isFramework,
  isRationaleStrategy,
  isSlideKind,
  PERSPECTIVE_FIELDS,
  type LockedFields,
  type Paper,
  type PaperGrouping,
  type Perspective,
} from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));

type Handler = (body: any) => Promise<unknown>;
const route = (path: string, fn: Handler) =>
  app.post(path, async (req, res) => {
    const t0 = Date.now();
    try {
      const out = await fn(req.body ?? {});
      console.log(`${path} ok in ${Date.now() - t0}ms`);
      res.json(out);
    } catch (e) {
      console.error(`${path} failed:`, (e as Error).message);
      res.status(400).json({ error: (e as Error).message });
    }
  });

const need = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};
const papersOf = (b: any): Paper[] => {
  need(Array.isArray(b.papers) && b.papers.length, "papers required");
  return b.papers as Paper[];
};
const intentOf = (b: any): string => {
  need(typeof b.intent === "string" && b.intent.trim(), "intent required");
  return b.intent.trim();
};
const perspectiveOf = (b: any): Perspective =>
  validatePerspective(b.perspective, new Set((b.perspective?.themes ?? []).flatMap((t: any) => t.paperIds ?? [])));

// process 1 — tool_1 execute
route("/api/fetch-papers", async (b) => {
  need(typeof b.scholarUrl === "string" && b.scholarUrl.trim(), "scholar URL required");
  return { papers: await fetchPapers(b.scholarUrl) };
});
// process 1 — model_1 assign
route("/api/assign-topics", async (b) => ({ paperTopics: await assignTopics(papersOf(b), intentOf(b)) }));
// process 2 — model_1 generate~
route("/api/topdown/candidates", async (b) => {
  need(isFramework(b.framework), "framework required");
  return { candidates: await generateCandidates(papersOf(b), intentOf(b), b.framework) };
});
// process 2 — model_2 translate
route("/api/embed", async (b) => {
  need(Array.isArray(b.texts) && b.texts.length, "texts required");
  return { embeddings: await embedTexts(b.texts.map(String)) };
});
// processes 3 & 5 — model_1 modify~
route("/api/refine", async (b) => {
  const locked = Object.fromEntries(PERSPECTIVE_FIELDS.map((f) => [f, !!b.locked?.[f]])) as LockedFields;
  return { perspective: await refinePerspective(perspectiveOf(b), locked, b.kind === "bottomup" ? "bottom-up" : "top-down") };
});
// process 4 — model_1 generate~
route("/api/bottomup/generate", async (b) => {
  need(isFramework(b.framework), "framework required");
  need(Array.isArray(b.grouping?.groups), "grouping required");
  return { perspective: await generateBottomUp(papersOf(b), intentOf(b), b.framework, b.grouping as PaperGrouping) };
});
// processes 6 & 7 — model_3 generate~
route("/api/illustration", async (b) => {
  need(isSlideKind(b.slideKind), "slide request required");
  return { svg: await generateIllustration(perspectiveOf(b), b.slideKind) };
});
// process 8 — model_1 generate~
route("/api/rationale", async (b) => {
  need(isRationaleStrategy(b.strategy), "rationale strategy required");
  return { rationale: await generateRationale(perspectiveOf(b), b.strategy) };
});

const dist = join(process.cwd(), "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
