// model_4 translate: text → embedding vector (a non-generative model).
// Provider boundary for embeddings; swap embed() to change the model.
import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

let extractor: Promise<FeatureExtractionPipeline> | null = null;

export async function embed(text: string): Promise<number[]> {
  extractor ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2") as Promise<FeatureExtractionPipeline>;
  const out = await (await extractor)(text, { pooling: "mean", normalize: true });
  return Array.from(out.data as Float32Array);
}
