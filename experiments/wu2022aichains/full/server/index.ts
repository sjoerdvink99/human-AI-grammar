import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runStep, type StepRequest } from "./ops.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

// One endpoint executes any chain step: [model extract|generate|compose|translate|evaluate|modify|expand|assign]
app.post("/api/step", async (req, res) => {
  const body = req.body as StepRequest;
  const t0 = Date.now();
  try {
    if (!body?.op || typeof body.prompt !== "string") throw new Error("op and prompt are required");
    const output = await runStep({ ...body, inputs: body.inputs || {} });
    res.json({ output, ms: Date.now() - t0 });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../dist");
app.use(express.static(dist));
app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
