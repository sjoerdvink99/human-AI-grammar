import { cosine } from "./vec";

/**
 * [tool match] query_embedding + database_image_embeddings* -> retrieved_results*
 * Returns indices and similarities of the top-k database rows.
 */
export function retrieveTopK(query: number[], dbEmbeddings: number[][], k: number) {
  return dbEmbeddings
    .map((e, index) => ({ index, similarity: cosine(query, e) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}
