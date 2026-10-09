// Process 1, from (r1 + r2 + r3) up to the data for the image map (r18).
import { embed, generateImage } from "./models.ts";
import {
  clusterHierarchy,
  combineVectors,
  extractKeywords,
  labelClusters,
  matchRelevance,
  projectPCA,
  selectRequests,
} from "../src/shared/tools.ts";
import type { GeneratedImage, GenerationConfig, PromptRow, RunState } from "../src/shared/types.ts";

export async function runProcess1(state: RunState, prompt: string, config: GenerationConfig, rows: PromptRow[]) {
  const set = (patch: Partial<RunState>) => Object.assign(state, patch);
  try {
    // [tool select]  r1 + r2 + r3 → r4*
    set({ status: "selecting", message: "Retrieving similar prompts" });
    const requests = selectRequests(prompt, config, rows);
    set({ requests, status: "generating", message: `Generating 0 / ${requests.length} images` });

    // [model_1 generate]~  → r5*   (images stream into state as they finish)
    const images: GeneratedImage[] = [];
    await Promise.all(
      requests.map(async (req) => {
        try {
          const svg = await generateImage(req);
          images.push({ id: `img${req.id.slice(3)}`, requestId: req.id, svg });
          set({ images: [...images].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })) });
        } catch {
          state.failed.push(req.id);
        }
        set({ message: `Generating ${images.length + state.failed.length} / ${requests.length} images` });
      }),
    );
    if (images.length === 0) throw new Error("No image could be generated.");
    images.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

    // [model_2 translate]  → r6 + r7*
    set({ status: "embedding", message: "Embedding prompt and images" });
    const v1 = await embed([{ kind: "text", content: prompt }, ...images.map((im) => ({ kind: "image" as const, content: im.svg }))]);
    const promptVector = v1[0];
    const imageVectors = Object.fromEntries(images.map((im, i) => [im.id, v1[i + 1]]));

    // [tool match]  → r8*
    const records = matchRelevance(promptVector, imageVectors, requests, images);

    // [model_2 translate]  r8* → r9* (images) + r10* (variant prompts)
    set({ message: "Embedding variant prompts" });
    const v2 = await embed([
      ...records.map((r) => ({ kind: "image" as const, content: images.find((im) => im.id === r.imageId)!.svg })),
      ...records.map((r) => ({ kind: "text" as const, content: r.request.prompt })),
    ]);
    const imageEmbeddings = Object.fromEntries(records.map((r, i) => [r.imageId, v2[i]]));
    const promptEmbeddings = Object.fromEntries(records.map((r, i) => [r.imageId, v2[records.length + i]]));

    set({ status: "analysing", message: "Projecting, clustering and labelling" });
    const combined = combineVectors(imageEmbeddings, promptEmbeddings); // [tool compose] → r11*
    const layout = projectPCA(combined); // [tool translate] → r12
    const tree = clusterHierarchy(combined); // [tool assign] → r13
    const { keywords, scores } = extractKeywords(records, tree); // [tool extract] → r14* + r15*
    const { labels, labelledTree } = labelClusters(tree, scores); // [tool match] → r16* + r17

    set({
      status: "done",
      message: `${images.length} images${state.failed.length ? `, ${state.failed.length} failed` : ""}`,
      result: {
        round: state.round,
        prompt,
        config,
        requests,
        images,
        promptVector,
        imageVectors,
        records,
        imageEmbeddings,
        promptEmbeddings,
        layout,
        tree,
        keywords,
        keywordScores: scores,
        labels,
        labelledTree,
      },
    });
  } catch (e) {
    set({ status: "error", error: e instanceof Error ? e.message : String(e), message: "Failed" });
  }
}
