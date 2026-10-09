// HTTP gateway for the model steps. Deterministic tools run in the browser (shared/).
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expandSummary, generateChart, generateWidget, modifyChart, repairChart, retryChart } from "./prompts";

const app = express();
app.use(express.json({ limit: "5mb" }));

type Handler = (body: any) => Promise<unknown>;
function route(name: string, handler: Handler) {
  app.post(`/api/model/${name}`, async (req, res) => {
    try {
      res.json(await handler(req.body));
    } catch (e) {
      console.error(`[${name}]`, e);
      res.status(500).json({ error: (e as Error).message });
    }
  });
}

route("expand-summary", (b) => expandSummary(b.summary, b.sampleRows ?? []));
route("generate-chart", (b) => generateChart(b.summary, b.sampleRows ?? [], b.chartPrompt));
route("repair-chart", (b) => repairChart(b.summary, b.chartPrompt, b.spec, b.chartError));
route("retry-chart", (b) => retryChart(b.summary, b.chartPrompt, b.repairedSpec, b.repairValidation));
route("modify-chart", (b) => modifyChart(b.summary, b.sampleRows ?? [], b.spec, b.context, b.editPrompt));
route("generate-widget", (b) => generateWidget(b));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
