import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { embeddingModel } from "@/domain/systems/embedding";

export interface EmbedRequest {
  id: number;
  text: string;
}

export type EmbedResponse = { id: number; vector: Float32Array } | { id: number; error: string };

let extractor: Promise<FeatureExtractionPipeline> | undefined;

self.onmessage = async ({ data: { id, text } }: MessageEvent<EmbedRequest>) => {
  try {
    extractor ??= pipeline("feature-extraction", embeddingModel.id, { dtype: embeddingModel.dtype });
    const output = await (await extractor)(text, { pooling: "mean", normalize: true });
    self.postMessage({ id, vector: output.data as Float32Array } satisfies EmbedResponse);
  } catch (error) {
    extractor = undefined;
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies EmbedResponse);
  }
};
