import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pipeline } from "@huggingface/transformers";
import { UMAP } from "umap-js";
import { z } from "zod";
import { corpusPassages, embeddingModel, fingerprint, neighborAgreement, normalizeLayout, quantize, type EmbeddingMap } from "@/domain/systems/embedding";
import { classify } from "@/domain/grammar/archetypes";
import { parseProcess } from "@/domain/grammar/parser";
import { systemInputSchema } from "@/domain/systems/schema";
import { embeddingDirectory, embeddingMapFile, embeddingVectorsFile } from "@/lib/embeddings";

const batchSize = 32;

const neighbors = 10;

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const systems = z.array(systemInputSchema).parse(JSON.parse(readFileSync("corpus/systems.json", "utf8")));
  const passages = corpusPassages(systems);
  const extract = await pipeline("feature-extraction", embeddingModel.id, { dtype: embeddingModel.dtype });

  const vectors: number[][] = [];
  for (let start = 0; start < passages.length; start += batchSize) {
    const batch = passages.slice(start, start + batchSize).map(({ text }) => text);
    const output = await extract(batch, { pooling: "mean", normalize: true });
    vectors.push(...(output.tolist() as number[][]));
    process.stdout.write(`\rEmbedded ${vectors.length} of ${passages.length} processes`);
  }
  process.stdout.write("\n");

  const labels = systems.flatMap((system) =>
    system.processes.map(({ rawExpression }) => {
      const result = parseProcess(rawExpression);
      return result.ok ? classify(result.process) : "unparsed";
    }),
  );
  const groups = systems.flatMap((system, index) => system.processes.map(() => index));
  const layout = normalizeLayout(new UMAP({ nComponents: 2, nNeighbors: 15, minDist: 0.15, random: seeded(7) }).fit(vectors));
  const map: EmbeddingMap = {
    model: embeddingModel.id,
    fingerprint: fingerprint(passages),
    agreement: neighborAgreement(vectors, labels, groups, neighbors),
    points: passages.map(({ key }, index) => ({ key, x: layout[index][0], y: layout[index][1] })),
  };

  mkdirSync(embeddingDirectory, { recursive: true });
  writeFileSync(embeddingMapFile, `${JSON.stringify(map)}\n`);
  writeFileSync(embeddingVectorsFile, quantize(vectors));
  console.log(`Wrote ${path.relative(process.cwd(), embeddingMapFile)} and ${path.relative(process.cwd(), embeddingVectorsFile)}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
