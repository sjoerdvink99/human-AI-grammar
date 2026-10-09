import express from "express";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  decomposeCode,
  generateCode,
  generateCompletion,
  generateRecommendations,
  matchPhrase,
  modifyCode,
} from "./operations.ts";
import { executePython } from "./execute.ts";
import type { DatasetInfo } from "../shared/types.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const PORT = Number(process.env.PORT || 3001);

const app = express();
app.use(express.json({ limit: "20mb" }));

type Handler = (body: any) => Promise<unknown>;
const route = (p: string, h: Handler) =>
  app.post(p, async (req, res) => {
    try {
      res.json(await h(req.body));
    } catch (e) {
      console.error(p, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

// ---------------------------------------------------------------- datasets
function safeName(name: string) {
  return path.basename(String(name)).replace(/[^\w.\- ]/g, "_");
}
async function datasetPath(name: string): Promise<string> {
  const n = safeName(name);
  for (const dir of [UPLOAD_DIR, DATA_DIR]) {
    const p = path.join(dir, n);
    if (existsSync(p)) return p;
  }
  throw new Error(`dataset not found: ${n}`);
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") out.push(cur), (cur = "");
    else cur += ch;
  }
  out.push(cur);
  return out;
}

async function describeDataset(name: string): Promise<DatasetInfo> {
  const text = await readFile(await datasetPath(name), "utf8");
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  const header = parseCsvLine(lines[0] ?? "");
  const rows = lines.slice(1, 200).map(parseCsvLine);
  const columns = header.map((h, i) => {
    const vals = rows.map((r) => r[i]).filter((v) => v !== undefined && v !== "");
    const numeric = vals.length > 0 && vals.every((v) => !isNaN(Number(v)));
    const date = !numeric && vals.length > 0 && vals.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v));
    return { name: h, dtype: numeric ? "numeric" : date ? "datetime" : "text", example: vals[0] ?? "" };
  });
  return { name: safeName(name), rows: lines.length - 1, columns, head: lines.slice(0, 6).join("\n") };
}

app.get("/api/datasets", async (_req, res) => {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const names = [
    ...(await readdir(DATA_DIR)).filter((f) => f.endsWith(".csv")),
    ...(await readdir(UPLOAD_DIR)).filter((f) => f.endsWith(".csv")),
  ];
  res.json({ datasets: [...new Set(names)] });
});
app.get("/api/datasets/:name", async (req, res) => {
  try {
    res.json(await describeDataset(req.params.name));
  } catch (e) {
    res.status(404).json({ error: String(e) });
  }
});
route("/api/datasets", async ({ name, csv }) => {
  if (typeof csv !== "string" || !csv.includes(",")) throw new Error("CSV text required");
  await mkdir(UPLOAD_DIR, { recursive: true });
  const n = safeName(name || "upload.csv").replace(/(\.csv)?$/i, ".csv");
  await writeFile(path.join(UPLOAD_DIR, n), csv);
  return describeDataset(n);
});

// ---------------------------------------------------------------- model steps
route("/api/generate", async ({ generationPrompt }) => ({ code: await generateCode(generationPrompt) }));
route("/api/decompose", async ({ promptTree, code }) => ({ stepMappings: await decomposeCode(promptTree, code) }));
route("/api/completion", async ({ promptTree, code, nodeId }) => ({
  completion: await generateCompletion(promptTree, code, nodeId),
}));
route("/api/modify", async ({ previousTree, promptTree, code }) => ({
  code: await modifyCode(previousTree, promptTree, code),
}));
route("/api/recommend", async ({ promptTree, code }) => ({
  recommendations: await generateRecommendations(promptTree, code),
}));
route("/api/match", async ({ promptTree, code, nodeId, phrase }) => ({
  correspondences: await matchPhrase(promptTree, code, nodeId, phrase),
}));

// ---------------------------------------------------------------- tool_2 execute
route("/api/execute", async ({ code, dataset }) => executePython(String(code ?? ""), await datasetPath(dataset)));

// ---------------------------------------------------------------- static (production)
if (process.env.NODE_ENV === "production") {
  const dist = path.join(ROOT, "dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
