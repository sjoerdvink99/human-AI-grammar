import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as ops from "./operations.ts";
import { composePrompt, translateThemeMap } from "../shared/tools.ts";

const app = express();
app.use(express.json({ limit: "2mb" }));

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (p: string, fn: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await fn(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

// P1
route("/api/brief/suggest", (b) => ops.suggestBrief(b.brief));
// P2
route("/api/compose", (b) => ({ prompt: composePrompt(b.brief, b.request ?? "") }));
route("/api/draft", (b) => ops.generateDraft(b.prompt));
// P4 / P5
route("/api/rewrite", (b) => ops.rewriteAlternatives(b.doc, b.brief, b.selection, b.instruction));
// P6
route("/api/critique", (b) => ops.critique(b.doc, b.selection));
route("/api/critique/refine", (b) => ops.refineCritiques(b.doc, b.selection, b.scores, b.critiques));
// P7
route("/api/critique/revise", (b) => ops.reviseFromCritique(b.doc, b.selection, b.scores, b.advice));
// P8
route("/api/labels", (b) => ops.generateLabels(b.brief, b.doc));
route("/api/labels/assign", (b) => ops.assignLabels(b.doc, b.labels));
route("/api/labels/map", (b) => translateThemeMap(b.doc, b.labels, b.assignments));
// P10
route("/api/labels/revise", (b) => ops.reviseForLabel(b.brief, b.doc, b.label, b.assignments));
// P11
route("/api/labels/evaluate", (b) => ops.evaluateForLabel(b.brief, b.doc, b.label, b.assignments));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
