// HTTP API. Each route implements one or more steps of the design's processes (P1–P7).
import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import type { ComparisonMode, Feature, LayoutPoint } from "../shared/types.ts";
import { axisIndicesForMode } from "../shared/axes.ts";
import {
  IMAGE_DIR,
  addImage,
  ensureDatasetImages,
  getImage,
  imageSize,
  loadFeedback,
  newId,
  rasterPath,
  resetSession,
  save,
  state,
} from "./store.ts";
import {
  model1ConsolidateWords,
  model1ExtractKansei,
  model2Embed,
  model3ComposePrompt,
  model3Expand,
  model4ExtractFeatures,
  model5Generate,
  model6Embed,
} from "./models.ts";
import { aggregateCandidates, applyGroups, tool1BuildNetwork, tool1FilterWords, tool1RecommendCars, tool1RelatedWords } from "./tools/network.ts";
import { externalGroupId, mapAddFeatures, mapAddImages, mapAddWords, mapStart, wordPath } from "./tools/thinkingMap.ts";
import { pca2d } from "./tools/reduce.ts";
import { GRID, tool4Decompose, tool4Evaluate, tool4Heatmap } from "./tools/relevance.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

type H = (req: express.Request, res: express.Response) => Promise<unknown>;
const route = (fn: H) => (req: express.Request, res: express.Response) => {
  fn(req, res)
    .then((r) => {
      save();
      if (!res.headersSent) res.json(r ?? { ok: true });
    })
    .catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });
};

ensureDatasetImages();

/** text embeddings with cache (model_2) */
async function embedTexts(texts: string[]): Promise<Record<string, number[]>> {
  const missing = [...new Set(texts)].filter((t) => !state.textEmbeddings[t]);
  if (missing.length) Object.assign(state.textEmbeddings, await model2Embed(missing));
  return Object.fromEntries(texts.map((t) => [t, state.textEmbeddings[t]]));
}

// ------------------------------------------------------------------ general
app.get("/api/state", route(async () => state));
app.post("/api/session/reset", route(async () => (resetSession(), state)));
app.get("/api/images/:id", (req, res) => {
  try {
    const img = getImage(req.params.id);
    res.type(img.mime).sendFile(path.join(IMAGE_DIR, img.file));
  } catch {
    res.status(404).end();
  }
});
app.get("/api/feedback", route(async () => loadFeedback()));

// ------------------------------------------------------------------ P1 Prepare Kansei semantic network
// [model_1 extract]: automotive_feedback_1 (+ car_images_1) → kansei_words_1
app.post(
  "/api/prep/extract",
  route(async () => {
    const feedback = loadFeedback();
    const byCar = new Map<string, typeof feedback>();
    for (const f of feedback) byCar.set(f.carId, [...(byCar.get(f.carId) ?? []), f]);
    const results = await Promise.all([...byCar.values()].map((recs) => model1ExtractKansei(recs)));
    state.prep.recordWords = Object.assign({}, ...results);
    state.prep.extracted = aggregateCandidates(state.prep.recordWords, feedback);
    state.prep.filtered = [];
    state.prep.consolidated = [];
    state.prep.stage = "extracted";
    state.prep.log.push(`model_1 extracted ${state.prep.extracted.length} distinct words from ${feedback.length} records`);
    return state.prep;
  }),
);
// [tool_1 select]: kansei_words_1 → kansei_words_2
app.post(
  "/api/prep/filter",
  route(async (req) => {
    state.prep.minCount = Math.max(1, Number(req.body?.minCount ?? state.prep.minCount));
    state.prep.filtered = tool1FilterWords(state.prep.extracted, state.prep.minCount);
    state.prep.consolidated = [];
    state.prep.stage = "filtered";
    state.prep.log.push(`tool_1 kept ${state.prep.filtered.length} words (count ≥ ${state.prep.minCount}, stoplist removed)`);
    return state.prep;
  }),
);
// [model_1 modify]~: kansei_words_2 → kansei_words_3
app.post(
  "/api/prep/consolidate",
  route(async () => {
    const groups = await model1ConsolidateWords(state.prep.filtered.map((c) => c.word));
    state.prep.consolidated = applyGroups(state.prep.filtered, groups);
    state.prep.stage = "consolidated";
    state.prep.log.push(`model_1 consolidated into ${state.prep.consolidated.length} words`);
    return state.prep;
  }),
);
// [human select]: kansei_words_3 → kansei_words_4 (keep flags, optional rename)
app.post(
  "/api/prep/review",
  route(async (req) => {
    const keep: Record<string, boolean> = req.body?.keep ?? {};
    for (const c of state.prep.consolidated) if (c.word in keep) c.keep = !!keep[c.word];
    return state.prep;
  }),
);
// [tool_1 compose]: kansei_words_4 + automotive_feedback_1 + car_images_1 → semantic_network_1
app.post(
  "/api/prep/build",
  route(async () => {
    const kept = state.prep.consolidated.filter((c) => c.keep);
    if (!kept.length) throw new Error("No Kansei words kept — review the list first.");
    const emb = await embedTexts(kept.map((k) => k.word));
    const cars = ensureDatasetImages();
    state.network = tool1BuildNetwork(kept, state.prep.recordWords, loadFeedback(), cars, emb);
    state.prep.stage = "built";
    state.prep.log.push(
      `tool_1 built network: ${state.network.words.length} words, ${state.network.wordCar.length} word–car and ${state.network.wordWord.length} word–word links`,
    );
    return { prep: state.prep, network: state.network };
  }),
);

const needNetwork = () => {
  if (!state.network) throw new Error("Prepare the Kansei semantic network first (tab 1).");
  return state.network;
};

// ------------------------------------------------------------------ P2 Diverge Kansei words
// [tool_2 compose]: kansei_word_1 + semantic_network_1 → thinking_map_1 + focus_word_1
app.post(
  "/api/map/start",
  route(async (req) => {
    needNetwork();
    const word = String(req.body?.word ?? "").trim().toLowerCase();
    if (!word) throw new Error("Enter a Kansei word.");
    return mapStart(word);
  }),
);
// [model_2 translate] → [tool_1 match] → [model_3 expand]~ → [tool_2 compose]
app.post(
  "/api/diverge",
  route(async (req) => {
    const net = needNetwork();
    const node = state.map.nodes.find((n) => n.id === req.body?.nodeId && n.type === "word");
    if (!node) throw new Error("Select a word node in the map.");
    const focusWord = node.label;
    const focusEmbedding = (await embedTexts([focusWord]))[focusWord];
    const related = tool1RelatedWords(net, focusWord, focusEmbedding);
    const avoid = state.map.nodes.filter((n) => n.type === "word").map((n) => n.label);
    const suggestions = await model3Expand(focusWord, related, avoid);
    const map = mapAddWords(node.id, suggestions);
    return { map, focusWord, focusEmbedding, related, suggestions };
  }),
);

// ------------------------------------------------------------------ P3 Translate a direction into features
// [human select] kansei_path_1 → [tool_1 match] → recommended_images_1 → [tool_2 compose]
app.post(
  "/api/recommend",
  route(async (req) => {
    const net = needNetwork();
    const nodeId = String(req.body?.nodeId ?? "");
    const kanseiPath = wordPath(nodeId);
    if (!kanseiPath.length) throw new Error("Select a word node to define a Kansei path.");
    const vecs = await embedTexts(kanseiPath);
    const ranked = tool1RecommendCars(net, kanseiPath, vecs);
    const imgs = ranked.map((r) => net.cars.find((c) => c.id === r.carId)!).filter(Boolean);
    state.kanseiPath = kanseiPath;
    state.recommendedImageIds = [...new Set([...state.recommendedImageIds, ...imgs.map((c) => c.imageId)])];
    const map = mapAddImages(nodeId, imgs.map((c) => ({ imageId: c.imageId, label: c.name })), "recommended");
    return { map, kanseiPath, ranked };
  }),
);
// [model_4 extract]~ (chosen_references_1 / imported_reference_1) → [tool_2 compose]
app.post(
  "/api/extract-features",
  route(async (req) => {
    const nodeIds: string[] = req.body?.nodeIds ?? [];
    const nodes = state.map.nodes.filter((n) => nodeIds.includes(n.id) && n.type === "image" && n.imageId);
    if (!nodes.length) throw new Error("Choose at least one image in the map.");
    const results = await Promise.all(
      nodes.map(async (n) => ({ node: n, features: await model4ExtractFeatures(rasterPath(getImage(n.imageId!)), n.imageId!) })),
    );
    for (const r of results) {
      mapAddFeatures(r.node.id, r.features);
      const target = r.node.role === "uploaded" ? "importedFeatures" : "referenceFeatures";
      state[target] = [...state[target].filter((f) => f.sourceImageId !== r.node.imageId), ...r.features];
    }
    return { map: state.map, features: results.flatMap((r) => r.features) };
  }),
);
// [human select] + [human modify] → candidate_features_1
app.post(
  "/api/candidate-features",
  route(async (req) => {
    state.candidateFeatures = (req.body?.features ?? []) as Feature[];
    return state.candidateFeatures;
  }),
);
// P5 [human select] → imported_feature_selection_1
app.post(
  "/api/imported-selection",
  route(async (req) => {
    state.importedFeatureSelection = (req.body?.features ?? []) as Feature[];
    return state.importedFeatureSelection;
  }),
);

// ------------------------------------------------------------------ P4 Suggest prompts and generate designs
// [model_3 compose]~: candidate_features_1 (+ kept imported features) + Kansei words → suggested_prompt_1
app.post(
  "/api/prompt/suggest",
  route(async () => {
    const feats = [...state.candidateFeatures, ...state.importedFeatureSelection];
    if (!feats.length) throw new Error("Select features first.");
    state.suggestedPrompt = await model3ComposePrompt(feats, state.kanseiPath);
    return { suggestedPrompt: state.suggestedPrompt };
  }),
);
// [model_5 generate]~: prompt → generated_images (also P7's regeneration loop)
app.post(
  "/api/generate",
  route(async (req) => {
    const prompt = String(req.body?.prompt ?? "").trim();
    if (!prompt) throw new Error("Prompt is empty.");
    const n = Math.min(4, Math.max(1, Number(req.body?.n ?? 3)));
    state.round += 1;
    const round = state.round;
    state.prompts.push({ round, text: prompt, source: prompt === state.suggestedPrompt ? "suggested" : "designer" });
    const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => model5Generate(prompt, i)));
    const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
    if (!ok.length) throw new Error(`Generation failed: ${(settled[0] as PromiseRejectedResult).reason?.message ?? "unknown"}`);
    const images = ok.map((svg, i) =>
      addImage({ id: newId("gen"), kind: "generated", name: `Design ${round}.${i + 1}`, mime: "image/svg+xml", prompt, round }, svg, "svg"),
    );
    state.generatedImageIds.push(...images.map((i) => i.id));
    return { round, images, failed: n - ok.length };
  }),
);
// [human select] chosen_image_1 → [tool_2 compose] thinking_map_5
app.post(
  "/api/map/add-generated",
  route(async (req) => {
    const img = getImage(String(req.body?.imageId));
    const parent = state.map.nodes.find((n) => n.id === req.body?.parentId) ?? null;
    return { map: mapAddImages(parent?.id ?? null, [{ imageId: img.id, label: img.name }], "generated") };
  }),
);

// ------------------------------------------------------------------ P5 Import an external reference
// uploaded_images_1 → [tool_2 compose] thinking_map_6
app.post(
  "/api/upload",
  upload.array("images", 10),
  route(async (req) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    const okTypes: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };
    const imgs = files
      .filter((f) => okTypes[f.mimetype])
      .map((f) =>
        addImage(
          { id: newId("up"), kind: "uploaded", name: f.originalname.replace(/\.[^.]+$/, ""), mime: f.mimetype as "image/png" | "image/jpeg" },
          f.buffer,
          okTypes[f.mimetype],
        ),
      );
    if (!imgs.length) throw new Error("Upload PNG or JPEG car images.");
    const gid = externalGroupId();
    return { map: mapAddImages(gid, imgs.map((i) => ({ imageId: i.id, label: i.name })), "uploaded"), images: imgs };
  }),
);

// ------------------------------------------------------------------ P6 Compare automobile images
// [human specify] comparison_mode → [model_6 translate] → [tool_3 translate] comparison_layout
app.post(
  "/api/compare",
  route(async (req) => {
    const mode = (req.body?.mode ?? "general") as ComparisonMode;
    if (!["general", "shape", "color", "texture"].includes(mode)) throw new Error("bad mode");
    const ids = [...new Set([...state.recommendedImageIds, ...state.generatedImageIds])];
    if (ids.length < 2) throw new Error("Need at least two recommended or generated images to compare.");
    const emb = await model6Embed(ids.map((id) => ({ key: id, path: rasterPath(getImage(id)), cache: true })));
    const idx = axisIndicesForMode(mode);
    const vecs = ids.map((id) => idx.map((i) => emb.images[id][i]));
    const pts = pca2d(vecs);
    const layout: LayoutPoint[] = ids.map((id, i) => ({ imageId: id, x: pts[i][0], y: pts[i][1] }));
    return { mode, layout, embeddings: Object.fromEntries(ids.map((id, i) => [id, vecs[i]])) };
  }),
);

// ------------------------------------------------------------------ P7 Inspect prompt-image relevance
// [tool_4 decompose] → [model_6 translate] → [tool_4 evaluate] → [tool_4 translate]
app.post(
  "/api/relevance",
  route(async (req) => {
    const img = getImage(String(req.body?.imageId));
    const keyword = String(req.body?.keyword ?? "").trim();
    if (!keyword) throw new Error("Select a keyword from the prompt.");
    const { originalPath, maskedPaths } = tool4Decompose(img);
    const emb = await model6Embed(
      [{ key: "original", path: originalPath }, ...maskedPaths.map((p, i) => ({ key: `m${i}`, path: p }))],
      [keyword],
      [keyword],
    );
    const patchRelevance = tool4Evaluate(emb.images.original, maskedPaths.map((_, i) => emb.images[`m${i}`]), emb.texts[keyword]);
    const { w, h } = imageSize(img);
    fs.rmSync(path.dirname(originalPath), { recursive: true, force: true });
    return { imageId: img.id, keyword, grid: GRID, patchRelevance, heatmapSvg: tool4Heatmap(patchRelevance, w, h) };
  }),
);

// ------------------------------------------------------------------ static (production)
const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
const server = app.listen(port, () => console.log(`API on http://localhost:${port}`));
server.requestTimeout = 0;
server.headersTimeout = 0;
