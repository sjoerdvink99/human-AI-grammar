// [model_1 translate]: gene_descriptions_1* (language) -> description_features_1* (numeric)
// The language model scores each description on a fixed set of functional dimensions (0..1).
// Output is validated (every gene present, exactly one number per dimension, clamped to [0,1])
// and cached on disk keyed by a hash of the inputs.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callLanguageModel, extractJson, registerOfflineHandler } from "./provider.ts";
import { hashString } from "../data/dataset.ts";

export const DESCRIPTION_DIMENSIONS = [
  "double-strand break repair / homologous recombination",
  "single-strand break / base excision repair",
  "mismatch repair",
  "replication stress response / fork protection",
  "cell-cycle checkpoint control",
  "mitosis / spindle",
  "chromatin remodeling / epigenetic regulation",
  "oncogenic growth signaling",
  "tumor suppressor function",
  "metabolism",
  "transcription regulation",
  "established drug target",
];

const TASK = "model_1 translate";
const cacheDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "cache");

const SYSTEM =
  "You are a molecular biology annotator. You convert short gene function descriptions into numeric feature vectors. " +
  "Reply with a single JSON object and nothing else. Do not use tools.";

function buildPrompt(items: { gene: string; description: string }[]): string {
  const dims = DESCRIPTION_DIMENSIONS.map((d, i) => `${i}. ${d}`).join("\n");
  const genes = items.map((x) => `${x.gene}: ${x.description}`).join("\n");
  return (
    `Score each gene description on these ${DESCRIPTION_DIMENSIONS.length} dimensions, from 0 (unrelated) to 1 (central role). ` +
    `Base the scores on the description text.\n\nDimensions:\n${dims}\n\nGenes:\n${genes}\n\n` +
    `Return JSON of the form {"features": {"GENE": [${DESCRIPTION_DIMENSIONS.map(() => "n").join(", ")}], ...}} ` +
    `with an entry for every gene listed above, in dimension order.`
  );
}

export function validateDescriptionFeatures(raw: unknown, genes: string[]): Record<string, number[]> {
  const obj = raw as { features?: Record<string, unknown> };
  if (!obj || typeof obj !== "object" || !obj.features) throw new Error("Model reply lacks a 'features' object");
  const out: Record<string, number[]> = {};
  const missing: string[] = [];
  for (const g of genes) {
    const v = obj.features[g];
    if (!Array.isArray(v) || v.length !== DESCRIPTION_DIMENSIONS.length || v.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
      missing.push(g);
      continue;
    }
    out[g] = (v as number[]).map((x) => Math.min(1, Math.max(0, x)));
  }
  if (missing.length) throw new Error(`Invalid or missing feature vectors for: ${missing.join(", ")}`);
  return out;
}

// Offline fallback: keyword matching, only used when MODEL_PROVIDER=offline.
const KEYWORDS = [
  ["double-strand", "recombination", "resection", "rad51", "end joining"],
  ["single-strand", "base excision", "gap"],
  ["mismatch", "microsatellite"],
  ["replication stress", "fork", "replication"],
  ["checkpoint", "g1", "g2/m", "arrest"],
  ["mitotic", "spindle", "mitosis", "centrosome", "cytokinesis"],
  ["chromatin", "swi/snf", "polycomb", "methylation", "h3k27"],
  ["growth", "oncogen", "gtpase", "signal", "pi3k", "mapk"],
  ["tumor suppressor", "loss", "deleted", "predisposes", "lost"],
  ["metabol", "phosphorylase", "mitochondrial", "methionine", "hif"],
  ["transcription", "e2f", "gene"],
  ["inhibitor", "target", "vulnerability"],
];
registerOfflineHandler(TASK, (req) => {
  const features: Record<string, number[]> = {};
  for (const line of req.prompt.split("\n")) {
    const m = line.match(/^([A-Z0-9]+): (.*)$/);
    if (!m) continue;
    const text = m[2].toLowerCase();
    features[m[1]] = KEYWORDS.map((kws) => Math.min(1, kws.filter((k) => text.includes(k)).length / 2));
  }
  return JSON.stringify({ features });
});

export async function translateDescriptions(items: { gene: string; description: string }[], log: (s: string) => void = () => {}): Promise<Record<string, number[]>> {
  const genes = items.map((x) => x.gene);
  const prompt = buildPrompt(items);
  const key = hashString(SYSTEM + prompt + (process.env.MODEL_PROVIDER ?? "claude")).toString(16);
  const cacheFile = path.join(cacheDir, `description_features_${key}.json`);
  if (fs.existsSync(cacheFile)) {
    log("loaded cached model_1 output");
    return JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      log(`calling language model (attempt ${attempt})`);
      const reply = await callLanguageModel({ task: TASK, system: SYSTEM, prompt });
      const features = validateDescriptionFeatures(extractJson(reply), genes);
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(features));
      return features;
    } catch (e) {
      lastError = e;
      log(`attempt ${attempt} failed: ${(e as Error).message}`);
    }
  }
  throw lastError;
}
