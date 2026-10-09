import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callModel, extractJson } from "./model.mjs";
import { SYSTEM, selectInitialPrompt, selectMorePrompt } from "./prompts.mjs";

const app = express();
app.use(express.json({ limit: "2mb" }));

const INTENTS = ["trend", "compare", "distribution", "correlation", "composition", "outliers"];

function checkBody(body, needExisting) {
  if (!INTENTS.includes(body?.intent)) throw new Error("intent must be one of " + INTENTS.join(", "));
  if (!body.dataset?.fields?.length) throw new Error("dataset summary missing");
  if (needExisting && !Array.isArray(body.existing)) throw new Error("existing specs missing");
}

async function run(req, res, promptFn, needExisting) {
  try {
    checkBody(req.body, needExisting);
    const text = await callModel(promptFn(req.body), { system: SYSTEM });
    res.json({ raw: extractJson(text) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message ?? e) });
  }
}

// [model select] → r9_1
app.post("/api/select", (req, res) => run(req, res, selectInitialPrompt, false));
// [model select] → r9_2 (loop)
app.post("/api/select-more", (req, res) => run(req, res, selectMorePrompt, true));

if (process.env.NODE_ENV === "production") {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`SketchLens API on http://localhost:${port}`));
