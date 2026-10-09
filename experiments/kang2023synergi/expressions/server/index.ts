import express from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import type { CitationContext, Clip, ThreadNode } from "../shared/types.ts";
import { normalizeArxivId } from "./arxiv.ts";
import { jobs, startThreadsJob } from "./pipeline.ts";
import { loadArxivPaper, openReference } from "./tools/tool6_library.ts";
import { generateThreadLabels } from "./models.ts";
import { applyLabels } from "./tools/tool5_threads.ts";

const app = express();
app.use(express.json({ limit: "10mb" }));

const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) =>
  fn(req, res).catch((e) => res.status(500).json({ error: String(e?.message ?? e) }));

// Process 1 starting point: load paper_1 by arXiv id or URL.
app.get(
  "/api/paper",
  wrap(async (req, res) => {
    const id = normalizeArxivId(String(req.query.arxiv ?? ""));
    if (!id) return res.status(400).json({ error: "Enter an arXiv id or URL, e.g. 2307.03172" });
    const paper = await loadArxivPaper(id);
    if (!paper) return res.status(404).json({ error: `No HTML full text found for arXiv:${id}` });
    res.json(paper);
  }),
);

// Process 2: start the thread pipeline from selected_clips_1.
app.post(
  "/api/threads",
  wrap(async (req, res) => {
    const clips = req.body?.clips as Clip[];
    if (!Array.isArray(clips) || !clips.length) return res.status(400).json({ error: "Select at least one clip." });
    res.json(startThreadsJob(clips));
  }),
);

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "unknown job" });
  res.json(job);
});

// Regenerate thread_labels (model_3 generate is generative; the user may ask for new labels).
app.post(
  "/api/relabel",
  wrap(async (req, res) => {
    const { hierarchy, contexts } = req.body as { hierarchy: ThreadNode; contexts: Record<string, CitationContext> };
    const strip = (n: ThreadNode): ThreadNode => ({ ...n, label: undefined, summary: undefined, children: n.children.map(strip) });
    const h1 = strip(hierarchy);
    res.json(applyLabels(h1, await generateThreadLabels(h1, contexts)));
  }),
);

// Process 6: tool_6 execute — open selected_reference_1 as paper_2.
app.post(
  "/api/open-reference",
  wrap(async (req, res) => {
    const ref = req.body?.ref;
    if (!ref?.title) return res.status(400).json({ error: "reference needs a title" });
    res.json(await openReference(ref));
  }),
);

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
