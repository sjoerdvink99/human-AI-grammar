/**
 * Process 1 "Iterative image creation and prompt refinement": the server-side
 * chain from [tool select] to the data needed by [tool compose] (browser_1).
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { BrowserItem, ClusterLevel, GenerationSettings, RetrievedResult, Run, Stage } from "../shared/types";
import { sampleParameters } from "../shared/tools/sample";
import { retrieveTopK } from "../shared/tools/retrieve";
import { jointEmbeddings } from "../shared/tools/joint";
import { layout2D } from "../shared/tools/layout";
import { agglomerativeCluster, cutLevels } from "../shared/tools/cluster";
import { groupKeywords } from "../shared/tools/tfidf";
import { recommendKeywords } from "../shared/tools/recommend";
import { generateImage } from "./model1Generate";
import { encodeImages, encodeTexts } from "./model2Encode";
import { diffusiondb, getDbEmbeddings, dbIdf, dbModifiers, SUBJECT_WEIGHT } from "./diffusiondb";

export const RETRIEVE_K = Number(process.env.RETRIEVE_K ?? 80);
export const CLUSTER_LEVELS = [3, 6, 12, 24];

const RUN_DIR = "data/runs";
export const GEN_DIR = "data/generated";
mkdirSync(RUN_DIR, { recursive: true });
mkdirSync(GEN_DIR, { recursive: true });

/** Server-only state per run: image_features (by browser item id). */
interface RunPrivate {
  imageFeatures: Record<string, number[]>;
}
export const runs = new Map<string, Run>();
export const runPrivate = new Map<string, RunPrivate>();

for (const f of existsSync(RUN_DIR) ? readdirSync(RUN_DIR) : []) {
  if (!f.endsWith(".json")) continue;
  const { run, priv } = JSON.parse(readFileSync(`${RUN_DIR}/${f}`, "utf8"));
  if (run.status === "running") { run.status = "error"; run.error = "Server restarted during this run"; }
  runs.set(run.id, run);
  runPrivate.set(run.id, priv);
}

function save(run: Run) {
  writeFileSync(`${RUN_DIR}/${run.id}.json`, JSON.stringify({ run, priv: runPrivate.get(run.id) }));
}

const STAGES: [string, string][] = [
  ["select", "[tool select] sample hyper-parameters"],
  ["generate", "[model_1 generate]~ create images"],
  ["encode_query", "[model_2 translate] embed prompt and database"],
  ["retrieve", "[tool match] retrieve similar creations"],
  ["encode_features", "[model_2 translate] embed images and prompts"],
  ["joint", "[tool compose] joint embeddings"],
  ["layout", "[tool translate] 2D layout"],
  ["cluster", "[tool assign] hierarchical clusters"],
  ["extract", "[tool extract] TF-IDF keywords"],
  ["recommend", "[tool match] recommend keywords"],
  ["browser", "[tool compose] Image Browser View"],
];

function stage(run: Run, key: string, status: Stage["status"], detail?: string) {
  const s = run.stages.find((x) => x.key === key)!;
  s.status = status;
  s.detail = detail;
  save(run);
}

export function startRun(prompt: string, settings: GenerationSettings): Run {
  const id = randomUUID().slice(0, 8);
  const run: Run = {
    id,
    round: runs.size + 1,
    createdAt: new Date().toISOString(),
    prompt,
    generationSettings: settings,
    status: "running",
    stages: STAGES.map(([key, label]) => ({ key, label, status: "waiting" })),
    sampledParameters: [],
    generatedImages: [],
    retrievedResults: [],
    items: [],
    clusterLevels: [],
    recommendedKeywords: [],
  };
  runs.set(id, run);
  runPrivate.set(id, { imageFeatures: {} });
  execute(run).catch((e) => {
    run.status = "error";
    run.error = String(e?.message ?? e);
    const cur = run.stages.find((s) => s.status === "running");
    if (cur) cur.status = "error";
    save(run);
  });
  return run;
}

async function generateOne(run: Run, imgId: string) {
  const img = run.generatedImages.find((g) => g.id === imgId)!;
  img.status = "pending";
  img.error = undefined;
  try {
    const svg = await generateImage(run.prompt, img.params);
    const file = `${run.id}-${img.id}-${Date.now()}.svg`;
    writeFileSync(`${GEN_DIR}/${file}`, svg);
    img.url = `/media/generated/${file}`;
    img.status = "done";
  } catch (e) {
    img.status = "error";
    img.error = String((e as Error).message ?? e);
  }
  save(run);
}

async function execute(run: Run) {
  // [tool select] prompt + generation_settings -> sampled_parameters*
  stage(run, "select", "running");
  run.sampledParameters = sampleParameters(run.generationSettings, Math.random, `${run.id}-p`);
  run.generatedImages = run.sampledParameters.map((params, i) => ({
    id: `g${run.round}-${i + 1}`, runId: run.id, round: run.round, prompt: run.prompt, params, url: "", status: "pending" as const,
  }));
  stage(run, "select", "done", `${run.sampledParameters.length} parameter sets`);

  // [model_1 generate]~ -> generated_images*
  stage(run, "generate", "running");
  await Promise.all(run.generatedImages.map((g) => generateOne(run, g.id)));
  const ok = run.generatedImages.filter((g) => g.status === "done").length;
  if (ok === 0) throw new Error("model_1 produced no valid images: " + run.generatedImages[0]?.error);
  stage(run, "generate", "done", `${ok}/${run.generatedImages.length} images`);

  await analyze(run);
}

/**
 * Steps after generation. Re-run after an image is regenerated so the browser,
 * clusters and keywords reflect the current images.
 */
export async function analyze(run: Run) {
  run.status = "running";
  const priv = runPrivate.get(run.id)!;

  // [model_2 translate] prompt + diffusiondb -> query_embedding + database_image_embeddings*
  stage(run, "encode_query", "running");
  const [[queryEmbedding], dbEmb] = await Promise.all([encodeTexts([run.prompt]), getDbEmbeddings()]);
  stage(run, "encode_query", "done");

  // [tool match] -> retrieved_results*
  stage(run, "retrieve", "running");
  const top = retrieveTopK(queryEmbedding, dbEmb, RETRIEVE_K);
  run.retrievedResults = top.map(({ index, similarity }): RetrievedResult => ({
    ...diffusiondb[index], similarity, url: `/media/db/${diffusiondb[index].id}.svg`,
  }));
  stage(run, "retrieve", "done", `${run.retrievedResults.length} results`);

  // [model_2 translate] generated_images* + retrieved_results* -> image_features* + retrieved_prompt_features*
  stage(run, "encode_features", "running");
  const gens = run.generatedImages.filter((g) => g.status === "done");
  const svgs = gens.map((g) => readFileSync(`${GEN_DIR}/${g.url.split("/").pop()}`, "utf8"));
  const genFeatures = await encodeImages(svgs);
  // DB rows have no pixels: their image feature is their model_2 embedding (database_image_embeddings).
  const retrievedPromptFeatures = top.map(({ index }) => dbEmb[index]);
  const imageFeatures = [...genFeatures, ...retrievedPromptFeatures];
  const promptFeatures = [...gens.map(() => queryEmbedding), ...retrievedPromptFeatures];
  const ids = [...gens.map((g) => g.id), ...run.retrievedResults.map((r) => r.id)];
  priv.imageFeatures = Object.fromEntries(ids.map((id, i) => [id, imageFeatures[i]]));
  stage(run, "encode_features", "done");

  // [tool compose] -> joint_embeddings*
  stage(run, "joint", "running");
  const joint = jointEmbeddings(imageFeatures, promptFeatures);
  stage(run, "joint", "done");

  // [tool translate] -> image_layout
  stage(run, "layout", "running");
  const pos = layout2D(joint);
  run.items = [
    ...gens.map((g, i): BrowserItem => ({
      id: g.id, kind: "generated", url: g.url, prompt: g.prompt, guidanceScale: g.params.guidanceScale,
      seed: g.params.seed, steps: g.params.steps, sampler: "model_1", x: pos[i].x, y: pos[i].y,
    })),
    ...run.retrievedResults.map((r, j): BrowserItem => ({
      id: r.id, kind: "retrieved", url: r.url, prompt: r.prompt, guidanceScale: r.guidanceScale, seed: r.seed,
      steps: r.steps, sampler: r.sampler, similarity: r.similarity, x: pos[gens.length + j].x, y: pos[gens.length + j].y,
    })),
  ];
  stage(run, "layout", "done");

  // [tool assign] -> image_clusters (dendrogram cut at several levels)
  stage(run, "cluster", "running");
  const dendro = agglomerativeCluster(pos);
  const cuts = cutLevels(pos, dendro, CLUSTER_LEVELS);
  stage(run, "cluster", "done", cuts.map((c) => c.groups.length).join("/") + " clusters");

  // [tool extract] -> candidate_keywords* + keyword_importance*
  stage(run, "extract", "running");
  const candidates = cuts.flatMap((cut, li) =>
    cut.groups.map((g, gi) => ({
      clusterId: `L${li}-C${gi}`,
      keywords: groupKeywords(g.members.map((m) => run.items[m].prompt), dbIdf, 10, (k) => (dbModifiers.has(k) ? 1 : SUBJECT_WEIGHT)),
    })),
  );
  stage(run, "extract", "done");

  // [tool match] -> recommended_keywords* + keyword_cluster_links
  stage(run, "recommend", "running");
  const { perCluster, recommended } = recommendKeywords(run.prompt, candidates);
  run.recommendedKeywords = recommended;
  run.clusterLevels = cuts.map((cut, li): ClusterLevel => ({
    k: cut.k,
    clusters: cut.groups.map((g, gi) => ({
      id: `L${li}-C${gi}`,
      level: li,
      parentId: li > 0 && g.parentIndex !== undefined && g.parentIndex >= 0 ? `L${li - 1}-C${g.parentIndex}` : undefined,
      members: g.members.map((m) => run.items[m].id),
      cx: g.cx,
      cy: g.cy,
      keywords: perCluster.get(`L${li}-C${gi}`) ?? [],
    })),
  }));
  stage(run, "recommend", "done", `${recommended.length} keywords`);

  // [tool compose] -> browser_1 (rendered client-side from the run)
  stage(run, "browser", "done");
  run.status = "done";
  save(run);
}

export async function regenerateImage(run: Run, imageId: string) {
  run.status = "running";
  for (const s of run.stages) if (s.key !== "select") s.status = "waiting";
  stage(run, "generate", "running");
  await generateOne(run, imageId);
  stage(run, "generate", "done");
  await analyze(run);
}
