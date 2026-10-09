// Express backend: dataset, system spec, history, tool_2 functions, LaTeX rendering and all model calls.
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATASET } from "./dataset.ts";
import { SYSTEM_SPEC } from "./systemSpec.ts";
import { runFunctions, FUNCTION_CATALOG } from "./insightFunctions.ts";
import { renderBeamer } from "./latex.ts";
import { endRound, getHistory, resetHistory, saveStep } from "./history.ts";
import * as P from "./pipelines.ts";
import type { FunctionCall, HistoryStep, SelectionContext } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "50mb" }));

const rowsFor = (ids: number[]) => {
  const s = new Set(ids);
  return DATASET.filter((r) => s.has(r.id));
};

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (method: "get" | "post", url: string, fn: Handler) =>
  app[method](url, async (req, res) => {
    try {
      res.json(await fn(method === "get" ? req.query : req.body));
    } catch (e) {
      console.error(url, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

// developer-side configuration and data (tool_1 data handlers)
route("get", "/api/spec", () => SYSTEM_SPEC);
route("get", "/api/data", () => DATASET);
route("get", "/api/functions", () => FUNCTION_CATALOG);
route("get", "/api/history", () => getHistory());

// P1
let tourCache: Promise<unknown> | null = null;
route("post", "/api/tour", (b: { regenerate?: boolean }) => {
  if (!tourCache || b.regenerate) {
    tourCache = P.generateTourSteps(SYSTEM_SPEC);
    tourCache.catch(() => (tourCache = null));
  }
  return tourCache;
});

// P2
route("post", "/api/direct/select", (b: { task: string; context: SelectionContext }) =>
  P.selectFunctions(SYSTEM_SPEC, b.task, b.context, getHistory()),
);
route("post", "/api/direct/compute", (b: { calls: FunctionCall[]; ids: number[] }) =>
  runFunctions(b.calls, rowsFor(b.ids), DATASET),
);
route("post", "/api/direct/assess", (b: { task: string; context: SelectionContext; insights: any[] }) =>
  P.assessInsights(SYSTEM_SPEC, b.task, b.context, b.insights, getHistory()),
);

// P3
route("post", "/api/questions/types", (b: { task: string; context: SelectionContext }) =>
  P.selectInsightTypes(SYSTEM_SPEC, b.task, b.context, getHistory()),
);
route("post", "/api/questions/propose", (b: { task: string; context: SelectionContext; types: any[] }) =>
  P.proposeQuestions(SYSTEM_SPEC, b.task, b.context, b.types, getHistory()),
);
route("post", "/api/questions/analyze", (b: { task: string; context: SelectionContext; ids: number[]; question: string }) =>
  P.analyzeText(SYSTEM_SPEC, b.task, b.context, b.question, rowsFor(b.ids)),
);

// P4
route("post", "/api/ask", (b: { question: string; viewState: { description: string; selectionIds: number[] } }) =>
  P.answerQuestion(SYSTEM_SPEC, DATASET, b.viewState, b.question),
);

// history (saving is the end of P2/P3's closing tool_1 step)
route("post", "/api/history/step", (b: { task: string; step: Omit<HistoryStep, "id" | "time"> }) => saveStep(b.task, b.step));
route("post", "/api/history/end", () => (endRound(), getHistory()));
route("post", "/api/history/reset", () => (resetHistory(), getHistory()));

// P5
/** [tool_1 extract]: selected_path → selected_history + screenshots* */
route("post", "/api/report/extract", (b: { roundId: string }) => {
  const round = getHistory().rounds.find((r) => r.id === b.roundId);
  if (!round) throw new Error("unknown round");
  const screenshots = round.steps.flatMap((s, si) =>
    s.screenshots.map((src, k) => ({ name: `step${si + 1}_${k + 1}`, caption: `Step ${si + 1}: ${s.selection.description}`, src })),
  );
  return { selectedHistory: round, screenshots };
});
route("post", "/api/report/draft", (b: { selectedHistory: { task: string; steps: HistoryStep[] }; screenshots: P.ScreenshotRef[] }) =>
  P.draftReport(b.selectedHistory.steps, b.selectedHistory.task, b.screenshots),
);
route("post", "/api/report/latex", (b: { draft: string; screenshots: P.ScreenshotRef[] }) => P.draftToLatex(b.draft, b.screenshots));
route("post", "/api/report/render", (b: { latex: string; screenshots: { name: string; src: string }[] }) =>
  renderBeamer(b.latex, Object.fromEntries(b.screenshots.map((s) => [s.name, s.src]))),
);

if (process.env.NODE_ENV === "production") {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
