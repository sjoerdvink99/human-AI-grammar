import express from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as P from "./prompts";

const app = express();
app.use(express.json({ limit: "2mb" }));

type Handler = (body: any) => Promise<unknown>;
const route = (path: string, h: Handler) =>
  app.post(`/api/${path}`, async (req, res) => {
    const t = Date.now();
    try {
      const out = await h(req.body);
      console.log(`[model] ${path} ok in ${Date.now() - t}ms`);
      res.json(out);
    } catch (e) {
      console.error(`[model] ${path} failed:`, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// P1
route("main-ideas", async (b) => ({ ideas: await P.generateMainIdeas(b.notes, b.topic) }));
route("points", async (b) => ({ groups: await P.generatePoints(b.notes, b.topic, b.ideas) }));
// P4, P5, P7, P9 (second half)
route("sections", async (b) => ({ sections: await P.generateSections(b.outline, b.sectionIds, b.reason ?? "") }));
// P6
route("brainstorm/angles", async (b) => ({ angles: await P.brainstormAngles(b.outline, b.draft, b.focus) }));
route("brainstorm/ideas", async (b) => ({ groups: await P.brainstormIdeas(b.outline, b.focus, b.angles) }));
// P7, P9
route("children", async (b) => ({ candidates: await P.generateChildren(b.outline, b.nodeId) }));
route("siblings", async (b) => ({ candidates: await P.generateSiblings(b.outline, b.nodeId) }));
// P8
route("critique", async (b) => ({ critiques: await P.critique(b.draft, b.span) }));
route("revise", async (b) => ({ revisions: await P.reviseForCritiques(b.draft, b.span, b.critiques) }));
// P10
route("node-revisions", async (b) => ({ revisions: await P.reviseNode(b.outline, b.edited, b.target) }));
route("change-note", async (b) => ({ note: await P.changeNote(b.edited, b.target) }));
// P12
route("alternatives", async (b) => ({ alternatives: await P.alternativeSections(b.outline, b.draft, b.nodeId) }));
// P13
route("rewrite", async (b) => ({ text: await P.rewriteExcerpt(b.draft, b.span, b.excerpt, b.instruction) }));

const dist = join(process.cwd(), "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port} (provider: ${process.env.MODEL_PROVIDER ?? "claude-cli"})`));
