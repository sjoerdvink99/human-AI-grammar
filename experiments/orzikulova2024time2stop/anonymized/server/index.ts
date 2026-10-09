import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import * as P from "./processes.js";

const app = express();
app.use(express.json({ limit: "20mb" }));

let busy: string | null = null; // one model-backed operation at a time

const wrap =
  (fn: (req: Request) => unknown | Promise<unknown>, label?: string) =>
  async (req: Request, res: Response, next: NextFunction) => {
    if (label && busy) return res.status(409).json({ error: `Busy: ${busy}` });
    try {
      if (label) busy = label;
      const result = await fn(req);
      res.json(result ?? publicState());
    } catch (e) {
      if (e instanceof P.UserError) res.status(400).json({ error: e.message });
      else next(e);
    } finally {
      if (label) busy = null;
    }
  };

function publicState() {
  const { features, ...rest } = P.state;
  return { ...rest, featureCount: features.length, busy };
}

app.get("/api/state", wrap(() => publicState()));
app.post("/api/reset", wrap(() => P.reset()));
app.post("/api/corpus/sample", wrap(() => P.loadSample()));
app.post("/api/corpus/csv", wrap((req) => P.loadCsv(String(req.body.csv ?? ""), req.body.textColumn || undefined)));

// process 1
app.post("/api/p1/select", wrap((req) => P.process1Select(req.body.ids ?? [])));
app.post("/api/p1/train", wrap((req) => P.process1LabelAndTrain(req.body.labels ?? {}), "training the first classifier"));
// process 2
app.post("/api/p2/next", wrap(() => P.process2Next(), "asking the model for a label"));
app.post("/api/p2/answer", wrap(async (req) => {
  const outcome = await P.process2Answer(String(req.body.label ?? ""), req.body.feedback ?? {});
  return { ...publicState(), outcome };
}, "retraining the classifier"));
app.post("/api/p2/revert", wrap((req) => P.revertClassifier(Number(req.body.version))));
// process 3
app.get("/api/p3/kwic", wrap((req) => P.process3Kwic(String(req.query.term ?? ""))));
// process 4
app.get("/api/p4/features", wrap(() => P.process4Features()));
app.post("/api/p4/assign", wrap((req) => P.process4Assign(String(req.body.term ?? ""), String(req.body.label ?? ""))));

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
server.requestTimeout = 600_000;
