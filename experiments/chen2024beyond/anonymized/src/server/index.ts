// HTTP API: one endpoint per transformation (except evaluate/rank, which run in shared code on the client).
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addDataset, getDataset, listDatasets, parseCsv } from "./data";
import { executeSpec, validateSpec } from "./execute";
import { generateSpecs, generateStory, illustrate, polishInsights, refineSpecs, repairSpecs } from "./models";
import { composeAnalystPrompt, composeIllustrationPrompts, composeResultSentence } from "./tools";

const app = express();
app.use(express.json({ limit: "20mb" }));

const route = (path: string, fn: (body: any) => Promise<unknown> | unknown) =>
  app.post(path, async (req, res) => {
    const t0 = Date.now();
    try {
      res.json(await fn(req.body));
      console.log(`${path} ok ${Date.now() - t0}ms`);
    } catch (e) {
      console.error(`${path} failed:`, (e as Error).message);
      res.status(500).json({ error: (e as Error).message });
    }
  });

app.get("/api/datasets", (_req, res) => { res.json(listDatasets()); });
route("/api/datasets", ({ name, csv }) => {
  const id = `upload_${Date.now()}`;
  const ds = parseCsv(String(csv), id, String(name || "Uploaded CSV"));
  addDataset(ds);
  return ds.info;
});

// ---- Process 1
route("/api/p1/compose", ({ r1, r2, r3 }) => {
  if (!String(r1 ?? "").trim()) throw new Error("r1 (question) is required");
  return { r4: composeAnalystPrompt(r1, r2, r3 ?? [], getDataset(r2.datasetId).info) };
});
route("/api/p1/generate-specs", async ({ r4 }) => ({ r5: await generateSpecs(r4) }));
route("/api/p1/repair-specs", async ({ r5, datasetId }) => {
  const ds = getDataset(datasetId);
  const problems: Record<string, string> = {};
  for (const s of r5) {
    try { validateSpec(s, ds); } catch (e) { problems[s.id] = (e as Error).message; }
  }
  return { r5: await repairSpecs(r5, ds.info, problems), problems };
});
route("/api/p1/refine-specs", async ({ r5 }) => ({ r5: await refineSpecs(r5) }));
route("/api/p1/execute", ({ r5, datasetId }) => {
  const ds = getDataset(datasetId);
  return { r6: r5.map((s: any) => executeSpec(s, ds)) };
});
route("/api/p1/compose-results", ({ r6 }) => ({ r7: r6.map(composeResultSentence) }));
route("/api/p1/polish", async ({ r7 }) => ({ r7: await polishInsights(r7) }));

// ---- Process 3
route("/api/p3/story", async ({ r11 }) => {
  if (!String(r11 ?? "").trim()) throw new Error("r11 (insight) is required");
  const { story, storyboard } = await generateStory(r11);
  return { r12: story, r13: storyboard };
});
route("/api/p3/compose-prompts", ({ r14 }) => ({ r15: composeIllustrationPrompts(r14) }));
route("/api/p3/illustrate", async ({ prompt }) => ({ illustration: await illustrate(prompt) }));

const dist = fileURLToPath(new URL("../../dist", import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
