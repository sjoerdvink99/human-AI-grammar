import { normalize } from "./vec";

/**
 * [tool compose] image_features* + retrieved_prompt_features* -> joint_embeddings*
 * Joint embedding = normalised sum of the normalised image and prompt vectors.
 */
export function jointEmbeddings(imageFeatures: number[][], promptFeatures: number[][]): number[][] {
  return imageFeatures.map((f, i) => {
    const a = normalize(f);
    const b = normalize(promptFeatures[i] ?? f);
    return normalize(a.map((v, j) => v + b[j]));
  });
}
