import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { EmbeddingMap } from "@/domain/systems/embedding";

export const embeddingDirectory = path.join(process.cwd(), "public", "embeddings");

export const embeddingMapFile = path.join(embeddingDirectory, "map.json");

export const embeddingVectorsFile = path.join(embeddingDirectory, "vectors.bin");

export function loadEmbeddingMap(): EmbeddingMap | undefined {
  return existsSync(embeddingMapFile) ? (JSON.parse(readFileSync(embeddingMapFile, "utf8")) as EmbeddingMap) : undefined;
}
