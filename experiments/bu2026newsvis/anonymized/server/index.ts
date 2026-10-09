// HTTP API: one endpoint per transformation (or per short run of transformations within a process).
import express, { type Request, type Response } from "express";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyProject, type Project } from "../shared/types.js";
import * as M from "./processes.js";
import { tool1MatchChunks } from "./tools/tfidf.js";
import { listCatalog, tool2MatchCatalog } from "./tools/catalog.js";
import { tool3Evaluate, tool3Execute, tool3Translate } from "./tools/vega.js";
import { tool5Execute, tool5Match } from "./tools/bind.js";
import { AUDIO_DIR, tool4Translate } from "./tools/tts.js";

const app = express();
app.use(express.json({ limit: "50mb" }));
const DATA = join(process.cwd(), "data");
const PROJECT = join(DATA, "project.json");
mkdirSync(AUDIO_DIR, { recursive: true });
app.use("/audio", express.static(AUDIO_DIR));

const route = (path: string, fn: (body: any) => Promise<unknown> | unknown) =>
  app.post(path, async (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      res.json(await fn(req.body));
      console.log(`${path} ok ${Date.now() - t0}ms`);
    } catch (e) {
      console.error(`${path} failed:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// Persistence of the whole project.
app.get("/api/project", (_req, res) => res.json(existsSync(PROJECT) ? { ...emptyProject(), ...JSON.parse(readFileSync(PROJECT, "utf8")) } : emptyProject()));
app.put("/api/project", (req, res) => {
  writeFileSync(PROJECT, JSON.stringify(req.body as Project));
  res.json({ ok: true });
});
app.get("/api/catalog", (_req, res) => res.json(listCatalog()));

// Process 1
route("/api/p1/decompose", ({ documents }) => M.decomposeDocuments(documents)); // [model_1 decompose]
route("/api/p1/match", ({ chunks, questions }) => tool1MatchChunks(chunks, questions)); // [tool_1 match]
route("/api/p1/assign", ({ chunks, relevant }) => M.assignLabels(chunks, relevant)); // [model_1 assign]
route("/api/p1/compose-sections", ({ chunks, labels }) => M.composeSections(chunks, labels)); // [model_1 compose]~
route("/api/p1/compose-outline", ({ sectionDrafts }) => M.composeOutline(sectionDrafts)); // [model_1 compose]~

// Process 3 / 4
route("/api/p3/script", ({ outline, style }) => M.generateScript(outline, style)); // [model_1 generate]~
route("/api/p3/expand", ({ script, outline, style }) => M.expandImagePrompts(script, outline, style)); // [model_1 expand]~
route("/api/p3/illustrate", ({ prompt }) => M.generateIllustration(prompt)); // [model_2 generate]~ (also P4)

// Process 5 / 6
route("/api/p5/match", ({ outline, dataRequest }) => tool2MatchCatalog(outline, dataRequest)); // [tool_2 match]
route("/api/p6/select", ({ outline, table, dataRequest }) => M.selectFromTable(outline, table, dataRequest)); // [model_1 select]

// Process 7 / 8
route("/api/p7/spec", ({ table, script }) => M.generateChartSpec(table, script)); // [model_1 generate]~
route("/api/p7/evaluate", ({ spec }) => tool3Evaluate(spec)); // [tool_3 evaluate]
route("/api/p7/execute", ({ spec, table, config }) => tool3Execute(spec, table, config)); // [tool_3 execute] (also P8)

// Process 9 / 10
route("/api/p9/segments", ({ spec, outline, questions, animationTypes }) => M.generateSegments(spec, outline, questions, animationTypes)); // [model_1 generate]~
route("/api/p9/translate-graph", ({ spec, table, config }) => tool3Translate(spec, table, config)); // [tool_3 translate]
route("/api/p9/match", ({ segments, sceneGraph }) => tool5Match(segments, sceneGraph)); // [tool_5 match]
route("/api/p9/tts", ({ segments }) => tool4Translate(segments)); // [tool_4 translate] (also P10)
route("/api/p9/execute", ({ svg, sceneGraph, boundSegments, audio, timings }) => tool5Execute(svg, sceneGraph, boundSegments, audio, timings)); // [tool_5 execute]

// Process 11 / 12
route("/api/p11/extract", ({ svg, kind }) => M.extractForeground(svg, kind)); // [model_3 extract] (also P12)

if (process.env.NODE_ENV === "production") {
  const dist = join(process.cwd(), "dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api\/|\/audio\/).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
