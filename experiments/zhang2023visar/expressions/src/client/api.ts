import { useCallback, useState } from "react";
import type { AspectPointsOut, Fallacy } from "../shared/api.ts";
import type { Outline } from "../shared/outline.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `request failed (${res.status})`);
  return data as T;
}

type Items = { items: string[] };

export const api = {
  aspects: (text: string, argument: string) => post<Items>("/api/aspects", { text, argument }),
  discussionPoints: (b: { argument: string; aspects: string[]; text?: string; draft?: string }) =>
    post<AspectPointsOut>("/api/discussion-points", b),
  elaborationAspects: (draft: string, focus: string) => post<Items>("/api/elaboration-aspects", { draft, focus }),
  counterarguments: (draft: string, focus: string) => post<Items>("/api/counterarguments", { draft, focus }),
  evidence: (draft: string, focus: string) => post<Items>("/api/evidence", { draft, focus }),
  fallacies: (draft: string, focus: string) => post<{ fallacies: Fallacy[] }>("/api/fallacies", { draft, focus }),
  fallacyRevisions: (draft: string, focus: string, fallacies: Fallacy[]) =>
    post<Items>("/api/fallacy-revisions", { draft, focus, fallacies }),
  alternatives: (draft: string, focus: string) => post<Items>("/api/alternatives", { draft, focus }),
  refine: (b: { draft: string; block: string; focus: string; instruction: string }) => post<{ text: string }>("/api/refine", b),
  replacementTopics: (b: { outline: Outline; parentId: string; previousParentText: string; nodeId: string }) =>
    post<Items>("/api/replacement-topics", b),
  /** one request per node so progress can be shown; the server builds one prompt per node */
  async draftBlocks(outline: Outline, nodeIds: string[], draft: string | undefined, onProgress?: (done: number, total: number) => void) {
    const out: { nodeId: string; text: string }[] = [];
    let done = 0;
    let next = 0;
    onProgress?.(0, nodeIds.length);
    const worker = async () => {
      while (next < nodeIds.length) {
        const id = nodeIds[next++];
        const r = await post<{ blocks: { nodeId: string; text: string }[] }>("/api/draft-blocks", { outline, nodeIds: [id], draft });
        out.push(...r.blocks);
        onProgress?.(++done, nodeIds.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, nodeIds.length) }, worker));
    return out;
  },
};

/** loading / error state for one generative step (~) */
export function useStep() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setLoading(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setLoading(false);
    }
  }, []);
  return { loading, error, run };
}
