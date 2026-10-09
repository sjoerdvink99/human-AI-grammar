import express from "express";
import path from "node:path";
import fs from "node:fs";
import type { Exploration, ExploreEvent, Highlight } from "../shared/types.ts";
import { explore, relabel } from "./pipeline.ts";
import { getPaper, searchPapers } from "./s2.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));

/** Starting points for r1_1: search for a paper to read. */
app.get("/api/search", async (req, res) => {
  try {
    res.json(await searchPapers(String(req.query.q ?? ""), 8));
  } catch (e: any) {
    res.status(502).json({ error: e.message });
  }
});

/** P6 tool_6 execute: r20 (a chosen paper record) -> r1_2 (its text, loaded into the reader). */
app.get("/api/paper/:id", async (req, res) => {
  try {
    const p = await getPaper(req.params.id);
    if (!p) return res.status(404).json({ error: "Paper not found" });
    const meta = [p.authors?.slice(0, 4).join(", ") + (p.authors && p.authors.length > 4 ? " et al." : ""), p.year].filter(Boolean).join(" · ");
    const parts = [p.abstract, p.tldr && !p.abstract ? `TL;DR: ${p.tldr}` : null].filter(Boolean);
    res.json({
      id: p.paperId,
      paperId: p.paperId,
      title: p.title,
      meta,
      text: parts.join("\n\n") || "(No abstract available for this paper.)",
    });
  } catch (e: any) {
    res.status(502).json({ error: e.message });
  }
});

/** Process 2: streams progress as NDJSON, ending with the labeled cluster tree (r13_2). */
app.post("/api/explore", async (req, res) => {
  const { docId, docTitle, docPaperId, spans } = req.body as { docId: string; docTitle: string; docPaperId?: string; spans: Highlight[] };
  res.setHeader("Content-Type", "application/x-ndjson");
  const send = (ev: ExploreEvent) => res.write(JSON.stringify(ev) + "\n");
  if (!Array.isArray(spans) || !spans.length) {
    send({ type: "error", message: "Select at least one highlighted passage." });
    return res.end();
  }
  try {
    const x = await explore(docId, docTitle, spans, docPaperId, (step, actor, message) => send({ type: "step", step, actor, message }));
    send({ type: "done", exploration: x });
  } catch (e: any) {
    console.error(e);
    send({ type: "error", message: e.message ?? String(e) });
  }
  res.end();
});

/** Regenerate model_3 labels for an exploration. */
app.post("/api/relabel", async (req, res) => {
  try {
    res.json({ tree: await relabel(req.body as Exploration) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

const dist = path.resolve("dist");
if (process.env.NODE_ENV === "production" && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
