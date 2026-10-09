import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  answerQuestion, evaluateResults, generateAnswerCharts, generateQuestions, generateSuggestions,
  narrativeToHtml, selectAnalyses, selectFocus, writeNarrative, type SelectionContext,
} from "./processes";
import { runAnalyses } from "../shared/tools";

const app = express();
app.use(express.json({ limit: "20mb" }));

type Handler = (body: any) => Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any
const route = (p: string, h: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await h(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

const ctx = (b: any): SelectionContext => ({ r1: b.r1, r5: b.r5 ?? "", r8: b.r8, r10: b.r10, r6sample: b.r6sample }); // eslint-disable-line @typescript-eslint/no-explicit-any

// Process 1
route("/api/p1/suggest", async (b) => ({ r2: await generateSuggestions(b.r1) }));
// Process 2
route("/api/p2/select-analyses", async (b) => ({ r11: await selectAnalyses(ctx(b)) }));
route("/api/p2/run-analyses", async (b) => ({ r12: runAnalyses(b.r6, b.r1, b.r9, b.r11) })); // tool_2 execute
route("/api/p2/evaluate", async (b) => ({ r13: await evaluateResults(ctx(b), b.r12) }));
// Process 3
route("/api/p3/focus", async (b) => ({ r14: await selectFocus(ctx(b)) }));
route("/api/p3/questions", async (b) => ({ r15: await generateQuestions(ctx(b), b.r14) }));
route("/api/p3/answer-charts", async (b) => ({ r17: await generateAnswerCharts(ctx(b), b.r16) }));
// Process 4
route("/api/p4/ask", async (b) => {
  const out = await answerQuestion(b.r1, b.r6, b.r8, b.r18);
  return { r19: out.answer, r20: out.highlights };
});
// Process 5
route("/api/p5/narrative", async (b) => ({ r26: await writeNarrative(b.r24) }));
route("/api/p5/html", async (b) => ({ r27: await narrativeToHtml(b.r26, b.charts) }));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
