import { embed, extract } from "./api";
import { kmeans } from "./kmeans";
import { nameClusters } from "./tfidf";
import type { Doc, EmbedConfig, Themes } from "./types";

export const DEFAULT_EXTRACT_INSTRUCTION = "What is the main topic or point of this document?";

/** model_2 extract -> model_2 translate -> tool_3 assign -> tool_1 extract (process 5 and the tail of process 6) */
export async function buildThemes(
  docs: Doc[],
  opts: { instruction: string; maxWords: number; k: number; model: string; embedConfig: EmbedConfig },
  onStep?: (s: string) => void
): Promise<Themes> {
  onStep?.("model_2 extract: extracting a phrase per document…");
  const extractions = await extract(docs.map((d) => d.text), opts.instruction, opts.maxWords, opts.model);
  onStep?.("model_2 translate: embedding the phrases…");
  const vectors = await embed("model_2", extractions, opts.embedConfig);
  onStep?.("tool_3 assign + tool_1 extract: clustering and naming…");
  const assignments = kmeans(vectors, opts.k);
  const names = nameClusters(extractions, assignments);
  return { docs, extractions, vectors, assignments, names };
}
