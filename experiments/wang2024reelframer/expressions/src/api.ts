import type { GeneratedImage, ImagePrompt } from "../shared/types";

export async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!data.ok) throw new Error(data.error ?? "Request failed");
  return data.result as T;
}

/**
 * [model_3 generate]~ for a collection of prompts. Runs with limited concurrency and reports each
 * image as it finishes. Images whose prompt is unchanged in `previous` are carried forward.
 */
export async function generateImages(
  prompts: ImagePrompt[],
  onUpdate: (images: GeneratedImage[]) => void,
  previous: GeneratedImage[] = [],
  concurrency = 3,
): Promise<GeneratedImage[]> {
  const images: GeneratedImage[] = prompts.map((p) => {
    const prev = previous.find((i) => i.key === p.key && i.prompt === p.prompt && i.status === "done");
    return prev ?? { key: p.key, name: p.name, prompt: p.prompt, status: "pending" };
  });
  onUpdate([...images]);
  let next = 0;
  const worker = async () => {
    while (next < prompts.length) {
      const i = next++;
      if (images[i].status === "done") continue;
      try {
        const svg = await post<string>("/api/image", { image_prompt: prompts[i] });
        images[i] = { ...images[i], svg, status: "done", error: undefined };
      } catch (e) {
        images[i] = { ...images[i], status: "error", error: (e as Error).message };
      }
      onUpdate([...images]);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return images;
}
