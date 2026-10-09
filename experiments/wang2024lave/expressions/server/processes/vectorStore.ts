// Process 2: visual_narrations + video_ids → [model_4 translate] → video_embeddings → [tool_2 compose] → video_vector_store.
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../library.ts";
import { cosine, embed } from "../embed.ts";
import type { RankedVideo, VisualNarration } from "../../shared/types.ts";

const STORE_FILE = path.join(DATA_DIR, "vector_store.json");

interface VectorStore {
  entries: { videoId: number; vector: number[] }[];
}

let store: VectorStore = fs.existsSync(STORE_FILE) ? JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) : { entries: [] };

export function narrationText(n: VisualNarration): string {
  return `${n.title}. ${n.summary}`;
}

export async function addToVectorStore(videoId: number, narration: VisualNarration) {
  const vector = await embed(narrationText(narration)); // model_4 translate
  store.entries = store.entries.filter((e) => e.videoId !== videoId); // tool_2 compose
  store.entries.push({ videoId, vector });
  fs.writeFileSync(STORE_FILE, JSON.stringify(store));
}

export function removeFromVectorStore(videoId: number) {
  store.entries = store.entries.filter((e) => e.videoId !== videoId);
  fs.writeFileSync(STORE_FILE, JSON.stringify(store));
}

/** tool_2 match: rank every stored video by cosine similarity to the query embedding. */
export function match(queryEmbedding: number[]): RankedVideo[] {
  return store.entries
    .map((e) => ({ videoId: e.videoId, score: cosine(queryEmbedding, e.vector) }))
    .sort((a, b) => b.score - a.score);
}
