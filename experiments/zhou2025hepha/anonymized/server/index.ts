import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import type { AttributeSpec, ExtractionConfig } from "../shared/types.ts";
import { makeDemo } from "./demo.ts";
import { extract } from "./extract.ts";
import { diagnoseCurrent, runEditedRound, runLearnedRound } from "./rounds.ts";
import { parseRules } from "../shared/rules.ts";
import { IMAGE_DIR, emptyProject, getProject, reset, save, update } from "./store.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use("/images", express.static(IMAGE_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: IMAGE_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || ".png";
      cb(null, `${crypto.randomUUID().slice(0, 8)}${ext}`);
    },
  }),
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)),
});

const id = () => crypto.randomUUID().slice(0, 8);

app.get("/api/project", (_req, res) => res.json(getProject()));

app.post("/api/reset", (_req, res) => res.json(reset()));

app.post("/api/demo", (_req, res) => {
  reset();
  const items = makeDemo(IMAGE_DIR);
  const p = emptyProject();
  for (const it of items) {
    if (it.reference) p.references.push({ id: id(), file: it.file, name: it.file, label: it.label });
    else {
      const imageId = id();
      p.images.push({ id: imageId, file: it.file, name: it.file });
      p.labels.gold[imageId] = it.label;
    }
  }
  p.labels.vocabulary = ["warm", "cool", "neutral"];
  p.attributeSpec = {
    goal: "Sort simple shape drawings into warm, cool, and neutral images.",
    attributes: [{ name: "shape", type: "categorical", values: ["circle", "square", "triangle"], description: "the kind of shape drawn" }],
  };
  res.json(save(p));
});

// r1 / r2 upload
app.post("/api/images", upload.array("files"), (req, res) => {
  const kind = req.body.kind === "reference" ? "reference" : "dataset";
  const label = typeof req.body.label === "string" && req.body.label ? req.body.label : undefined;
  const files = (req.files as Express.Multer.File[]) ?? [];
  res.json(
    update((p) => {
      for (const f of files) {
        if (kind === "reference") p.references.push({ id: id(), file: f.filename, name: f.originalname, label });
        else {
          const imageId = id();
          p.images.push({ id: imageId, file: f.filename, name: f.originalname });
          if (label) p.labels.gold[imageId] = label;
        }
      }
    }),
  );
});

app.delete("/api/images/:id", (req, res) => {
  res.json(
    update((p) => {
      const img = [...p.images, ...p.references].find((i) => i.id === req.params.id);
      if (img) fs.rmSync(path.join(IMAGE_DIR, img.file), { force: true });
      p.images = p.images.filter((i) => i.id !== req.params.id);
      p.references = p.references.filter((i) => i.id !== req.params.id);
      p.records = p.records.filter((r) => r.imageId !== req.params.id);
      delete p.labels.gold[req.params.id];
      delete p.humanLabels[req.params.id];
    }),
  );
});

// r3: label vocabulary and known labels
app.put("/api/labels", (req, res) => {
  const vocabulary: string[] = [
    ...new Set(((req.body.vocabulary ?? []) as unknown[]).filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean)),
  ];
  res.json(
    update((p) => {
      p.labels.vocabulary = vocabulary;
      if (req.body.gold && typeof req.body.gold === "object") p.labels.gold = req.body.gold;
      for (const [k, v] of Object.entries(p.labels.gold)) if (!vocabulary.includes(v)) delete p.labels.gold[k];
    }),
  );
});

// Process 1: [human specify] r4 + r5, then [model extract] → r6 + r7
app.post("/api/extract", (req, res) => {
  const p = getProject();
  if (p.extraction.phase === "schema" || p.extraction.phase === "records")
    return res.status(409).json({ error: "extraction already running" });
  const spec = req.body.attributeSpec as AttributeSpec;
  const cfg = req.body.extractionConfig as ExtractionConfig;
  if (!p.images.length) return res.status(400).json({ error: "add dataset images first" });
  if (p.labels.vocabulary.length < 2) return res.status(400).json({ error: "define at least two labels" });
  update((q) => {
    q.attributeSpec = spec;
    q.extractionConfig = cfg;
    q.schema = [];
    q.records = [];
    q.rounds = [];
    q.currentRound = -1;
    q.humanLabels = {};
    q.extraction = { phase: "schema", done: 0, total: q.images.length, startedAt: new Date().toISOString() };
  });
  res.json(getProject());
  const q = getProject();
  extract(
    { images: q.images, references: q.references, vocabulary: q.labels.vocabulary, spec, cfg },
    (schema) => update((x) => ((x.schema = schema), (x.extraction.phase = "records"))),
    (recs) => update((x) => (x.records.push(...recs), (x.extraction.done = x.records.length))),
  )
    .then(() => update((x) => (x.extraction.phase = "done")))
    .catch((e: Error) => update((x) => (x.extraction = { ...x.extraction, phase: "error", message: e.message })));
});

// Processes 2 & 3: [human assign] r9 → tool chain → new round
app.post("/api/assign", (req, res) => {
  const p = getProject();
  const ids = (req.body.imageIds ?? []) as string[];
  const label = req.body.label as string | null;
  if (!p.records.length) return res.status(400).json({ error: "extract attributes first" });
  if (label !== null && !p.labels.vocabulary.includes(label)) return res.status(400).json({ error: "unknown label" });
  update((q) => {
    for (const i of ids) {
      if (!q.images.some((im) => im.id === i)) continue;
      if (label === null) delete q.humanLabels[i];
      else q.humanLabels[i] = label;
    }
    runLearnedRound(q);
  });
  res.json(getProject());
});

// Process 4: [tool evaluate] → r15
app.get("/api/diagnose", (_req, res) => res.json(diagnoseCurrent(getProject())));

// live validation while the human edits r10
app.post("/api/rules/check", (req, res) => {
  const p = getProject();
  res.json(parseRules(String(req.body.source ?? ""), p.schema, p.labels.vocabulary));
});

// Process 4: [human modify] r10_3 → [tool assign] → [tool evaluate]
app.post("/api/rules/apply", (req, res) => {
  try {
    update((q) => void runEditedRound(q, String(req.body.source ?? "")));
    res.json(getProject());
  } catch (e) {
    res.status(400).json({ error: (e as Error).message, errors: (e as { errors?: unknown }).errors });
  }
});

// Revisit an earlier round (versions are kept).
app.post("/api/rounds/:n/current", (req, res) => {
  const n = Number(req.params.n);
  res.json(
    update((q) => {
      const idx = q.rounds.findIndex((r) => r.n === n);
      if (idx < 0) return;
      q.currentRound = idx;
      // Reverting to a learned round also restores the r9 version it was learned from.
      const h = q.rounds[idx].humanLabels;
      if (h) q.humanLabels = { ...h };
    }),
  );
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
