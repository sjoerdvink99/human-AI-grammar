import express from "express";
import multer from "multer";
import { mkdtempSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CATALOG, DISTRICTS, VOCABULARY, loadDataset } from "./catalog.ts";
import { assignAttributes, assignTopic, extractConcepts, type Material } from "./pipeline.ts";
import { buildQuery, runSearch } from "./search.ts";
import { COLLECTIONS, RANKINGS } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "2mb" }));
const uploadDir = mkdtempSync(path.join(tmpdir(), "systemx-upload-"));
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)),
});

app.get("/api/catalog", (_req, res) => {
  res.json({ vocabulary: VOCABULARY, districts: DISTRICTS.map((d) => d.name), size: CATALOG.length });
});

/** Process 1 model steps. Runs as separate endpoints so the UI can show each step's output as it arrives. */
const sessions = new Map<string, Material & { question: string }>();

app.post("/api/interpret/start", upload.single("image"), (req, res) => {
  const question = String(req.body.question ?? "").trim();
  const text = String(req.body.text ?? "");
  if (!question) return res.status(400).json({ error: "A question (r1) is required." });
  if (!text.trim() && !req.file) return res.status(400).json({ error: "Attach text or an image as material (r2)." });
  let imagePath: string | undefined;
  if (req.file) {
    const ext = path.extname(req.file.originalname) || ".png";
    imagePath = req.file.path + ext;
    renameSync(req.file.path, imagePath);
  }
  const id = Math.random().toString(36).slice(2);
  sessions.set(id, { question, text, imagePath, imageName: req.file?.originalname });
  res.json({ session: id });
});

function session(id: unknown) {
  const s = sessions.get(String(id));
  if (!s) throw new Error("Unknown session; resubmit the question.");
  return s;
}

const ConceptsIn = z.array(z.object({ term: z.string(), kind: z.enum(["place", "time", "measure", "subject"]), evidence: z.string() }));
const AttrsIn = z.array(z.object({ term: z.string(), attribute: z.string(), why: z.string() }));

app.post("/api/interpret/extract", async (req, res) => {
  try {
    const s = session(req.body.session);
    res.json({ concepts: await extractConcepts(s.question, s) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});
app.post("/api/interpret/attributes", async (req, res) => {
  try {
    const s = session(req.body.session);
    res.json({ attributes: await assignAttributes(s.question, s, ConceptsIn.parse(req.body.concepts)) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});
app.post("/api/interpret/topic", async (req, res) => {
  try {
    const s = session(req.body.session);
    res.json({
      topic: await assignTopic(s.question, s, ConceptsIn.parse(req.body.concepts), AttrsIn.parse(req.body.attributes)),
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** Process 2: tool execute (r7 -> r8) */
app.post("/api/query", (req, res) => {
  try {
    const body = z
      .object({
        session: z.string(),
        collection: z.enum(COLLECTIONS),
        concepts: ConceptsIn,
        attributes: AttrsIn,
        topic: z.object({ topic: z.string(), confidence: z.number(), rationale: z.string() }).nullable(),
      })
      .parse(req.body);
    const s = session(body.session);
    res.json({ query: buildQuery(body.collection, s.text, body.concepts, body.attributes, body.topic as never) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

/** Process 2: tool execute (r8 + r9 -> r10*) */
app.post("/api/search", (req, res) => {
  try {
    const body = z
      .object({
        query: z.object({
          collection: z.enum(COLLECTIONS),
          topic: z.string().nullable(),
          variables: z.array(z.string()),
          places: z.array(z.string()),
          years: z.array(z.number()),
          keywords: z.array(z.string()),
        }),
        ranking: z.enum(RANKINGS),
      })
      .parse(req.body);
    res.json({ results: runSearch(body.query as never, body.ranking) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

/** Process 3 → r13: the selected dataset with rows. */
app.get("/api/datasets/:id", (req, res) => {
  const d = loadDataset(req.params.id);
  if (!d) return res.status(404).json({ error: "No such dataset" });
  res.json(d);
});

/** Static geometry for process 6 (r25 base, r27* features). */
app.get("/api/geography", async (_req, res) => {
  const { DISTRICTS, RIVERS, ROADS } = await import("./catalog.ts");
  res.json({ districts: DISTRICTS, rivers: RIVERS, roads: ROADS });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
