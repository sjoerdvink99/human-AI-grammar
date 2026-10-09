import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { corpusPassages, embeddingModel, fingerprint } from "@/domain/systems/embedding";
import { systemInputSchema } from "@/domain/systems/schema";
import { embeddingVectorsFile, loadEmbeddingMap } from "./embeddings";

describe("corpus embeddings", () => {
  const passages = corpusPassages(z.array(systemInputSchema).parse(JSON.parse(readFileSync("corpus/systems.json", "utf8"))));
  const map = loadEmbeddingMap();

  it("match the current corpus; run npm run corpus:embed after changing it", () => {
    expect(map?.fingerprint).toBe(fingerprint(passages));
    expect(map?.points.map(({ key }) => key)).toEqual(passages.map(({ key }) => key));
  });

  it("store one quantized vector per process", () => {
    expect(statSync(embeddingVectorsFile).size).toBe(passages.length * embeddingModel.dimensions);
  });
});
