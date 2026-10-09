import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";
import { CROP_DIR, SCENE_DIR, state, save, reset, usableCrops, type Thresholds } from "./store.ts";
import * as ml from "./ml.ts";
import {
  DESCRIPTORS, runJob, extractCrops, assignCategories, selectUsable, embedImages,
  composePhrasePrompt, generatePhrases, decomposePhrases, scoreRelevance, embedTexts,
} from "./pipeline.ts";
import { generateSampleScenes } from "./samples.ts";

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/files/scenes", express.static(SCENE_DIR));
app.use("/files/crops", express.static(CROP_DIR));

type H = (req: express.Request, res: express.Response) => unknown | Promise<unknown>;
const h = (fn: H) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? publicState());
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String((e as Error).message ?? e) });
  }
};

function publicState() {
  const c = state.concept;
  return {
    descriptors: DESCRIPTORS,
    scenes: state.scenes,
    crops: state.crops,
    r4Ids: state.r4Ids,
    clusters: state.clusters,
    projection: state.projection,
    job: state.job,
    concept: c,
    // r19: histogram of r18 (tool_2 translate)
    histogram: c?.relevance ? ml.histogram(Object.values(c.relevance), 20) : undefined,
  };
}

function requireConcept() {
  if (!state.concept) throw new Error("Name a concept first (Discover step).");
  return state.concept;
}

app.get("/api/state", h(() => publicState()));
app.post("/api/reset", h(() => reset()));

// ---------------------------------------------------------------- r1 input
const upload = multer({ dest: path.join(SCENE_DIR, "_tmp") });
app.post(
  "/api/scenes",
  upload.array("images", 200),
  h(async (req) => {
    for (const f of (req.files as Express.Multer.File[]) ?? []) {
      const id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const file = `${id}.png`;
      // normalise orientation and size so model_1 boxes map to pixels
      const info = await sharp(f.path).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).png().toFile(path.join(SCENE_DIR, file));
      fs.unlinkSync(f.path);
      state.scenes.push({ id, file, width: info.width, height: info.height, extracted: false });
    }
    save();
  }),
);
app.post("/api/samples", h(async (req) => generateSampleScenes(Number(req.body?.n ?? 20))));

// ---------------------------------------------------------------- Process 1
app.post(
  "/api/ingest",
  h(async () => {
    const nScenes = state.scenes.filter((s) => !s.extracted).length;
    await runJob("model_1 extract → crops", nScenes, async (tick) => {
      await extractCrops(tick);
      const pending = state.crops.filter((c) => !c.category).length;
      Object.assign(state.job!, { name: "model_2 assign → categories", done: 0, total: pending });
      await assignCategories(tick);
      selectUsable(); // tool_2 select
      const toEmbed = state.crops.filter((c) => state.r4Ids.includes(c.id) && !c.embedding).length;
      Object.assign(state.job!, { name: "model_2 translate → embeddings", done: 0, total: toEmbed });
      await embedImages(tick);
      state.clusters = undefined; // map must be recomputed for the new r4/r5
      state.projection = undefined;
    });
  }),
);

// ---------------------------------------------------------------- Process 2 (tool_1)
app.post(
  "/api/map",
  h((req) => {
    const crops = usableCrops();
    const vs = crops.map((c) => c.embedding!);
    const k = Number(req.body?.k ?? 6);
    const assign = ml.kmeans(vs, k); // tool_1 assign → r6
    const xy = ml.pca2(vs); // tool_1 translate → r7
    state.clusters = Object.fromEntries(crops.map((c, i) => [c.id, assign[i]]));
    state.projection = Object.fromEntries(crops.map((c, i) => [c.id, xy[i]]));
    save();
  }),
);

// ---------------------------------------------------------------- Process 3 (tool_2)
app.get(
  "/api/sample",
  h((req) => {
    const crops = usableCrops();
    const ids = ml.farthestPointSample(crops.map((c) => c.id), crops.map((c) => c.embedding!), Number(req.query.k ?? 12), Number(req.query.seed ?? 3));
    return { r11: ids };
  }),
);
app.post(
  "/api/match",
  h((req) => {
    const crops = usableCrops();
    const q = crops.find((c) => c.id === req.body.id);
    if (!q) throw new Error("unknown crop");
    return { r13: ml.nearest(q.embedding!, crops.map((c) => c.id), crops.map((c) => c.embedding!), Number(req.body.k ?? 12)) };
  }),
);

// ---------------------------------------------------------------- human assign → r10
app.post(
  "/api/concept",
  h((req) => {
    const name = String(req.body.name ?? "").trim();
    if (name.length < 2 || name.length > 60) throw new Error("Concept name must be 2–60 characters.");
    const seedIds: string[] = Array.isArray(req.body.seedIds) ? req.body.seedIds : [];
    state.concept = { name, source: req.body.source === "example" ? "example" : "map", seedIds };
    save();
  }),
);

// ---------------------------------------------------------------- Process 4
app.post(
  "/api/phrases/generate",
  h(async () => {
    const c = requireConcept();
    c.phrasePrompt = composePhrasePrompt(c.name); // tool_2 compose → r14
    c.phrasesRaw = await generatePhrases(c.phrasePrompt); // model_3 generate → r15
    const phrases = decomposePhrases(c.phrasesRaw); // tool_2 decompose → r16
    if (phrases.length < 3) throw new Error("The model returned too few usable phrases; regenerate.");
    c.phrases = phrases;
    c.keptPhrases = [];
    save();
  }),
);
app.post(
  "/api/phrases/keep",
  h((req) => {
    const c = requireConcept();
    const kept: string[] = (req.body.kept ?? []).filter((p: string) => c.phrases?.includes(p));
    c.keptPhrases = kept; // r17
    save();
  }),
);

// ---------------------------------------------------------------- Process 5
app.post(
  "/api/relevance",
  h(async () => {
    const c = requireConcept();
    const crops = usableCrops();
    await runJob("model_2 evaluate → relevance", crops.length, async (tick) => {
      c.relevance = await scoreRelevance(c.name, crops, tick); // r18
      c.positives = undefined;
      c.negatives = undefined;
    });
  }),
);
app.post(
  "/api/candidates",
  h((req) => {
    const c = requireConcept();
    if (!c.relevance) throw new Error("Score relevance first.");
    const t: Thresholds = {
      posMin: clamp(Number(req.body.posMin), 0, 1, 0.7),
      negMax: clamp(Number(req.body.negMax), 0, 1, 0.3),
      maxPerGroup: Math.round(clamp(Number(req.body.maxPerGroup), 1, 200, 24)),
    };
    if (t.negMax >= t.posMin) throw new Error("Negative threshold must be below the positive threshold.");
    c.thresholds = t; // r20
    save();
    return { ...ml.selectCandidates(c.relevance, t), state: publicState() }; // r21, r22
  }),
);
app.post(
  "/api/selections",
  h((req) => {
    const c = requireConcept();
    const valid = new Set(state.r4Ids);
    if (req.body.positives) c.positives = (req.body.positives as string[]).filter((id) => valid.has(id)); // r23
    if (req.body.negatives) c.negatives = (req.body.negatives as string[]).filter((id) => valid.has(id)); // r24
    save();
  }),
);

// ---------------------------------------------------------------- Process 6
app.post(
  "/api/train",
  h(async () => {
    const c = requireConcept();
    if (!c.positives?.length || !c.negatives?.length) throw new Error("Select at least one positive and one negative example.");
    await runJob("model_2 translate → text embeddings", 1, async (tick) => {
      c.textEmbeddings = await embedTexts([c.name, ...(c.keptPhrases ?? [])]); // r25
      tick();
      c.textPrior = ml.meanVector(c.textEmbeddings.map((t) => t.vector)); // tool_3 compose → r26
      c.training = ml.expandTrainingSet(c.positives!, c.negatives!); // tool_3 expand → r27, r28
      const byId = new Map(state.crops.map((x) => [x.id, x]));
      const train = c.training.filter((r) => r.split === "train");
      const center = ml.meanVector(usableCrops().map((x) => x.embedding!));
      const { weights, bias } = ml.trainLogistic(
        train.map((r) => byId.get(r.cropId)!.embedding!),
        train.map((r) => r.label),
        c.textPrior,
        center,
      ); // tool_3 train → r29, r30
      c.model = { weights, bias, trainedAt: new Date().toISOString() };
      c.metrics = undefined;
    });
  }),
);

// ---------------------------------------------------------------- Process 7
app.post(
  "/api/evaluate",
  h(() => {
    const c = requireConcept();
    if (!c.model || !c.training) throw new Error("Train the concept first.");
    const byId = new Map(state.crops.map((x) => [x.id, x]));
    let rows = c.training.filter((r) => r.split === "test");
    const heldOut = rows.length > 0;
    if (!heldOut) rows = c.training; // too few examples to hold any out
    const probs = rows.map((r) => ml.predict(c.model!.weights, c.model!.bias, byId.get(r.cropId)!.embedding!));
    c.metrics = [
      ...ml.evaluateClassifier(probs, rows.map((r) => r.label)),
      { name: heldOut ? "test examples" : "train examples (no held-out)", value: rows.length },
    ]; // r31
    save();
  }),
);

function clamp(v: number, lo: number, hi: number, dflt: number) {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;
}

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
