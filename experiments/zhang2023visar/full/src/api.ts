// Thin client for the prompt construction backend. One function per model operation.
import type { DiscussionPoint, Draft, DraftRequestItem, EvidenceSuggestion, Fallacy, Outline } from "./shared/types";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

type Ctx = { outline: Outline; draft: Draft; nodeId: string };

export const api = {
  aspects: (text: string, argument: string) => post<{ aspects: string[] }>("/api/aspects", { text, argument }),
  discussionPoints: (text: string, argument: string, aspects: string[]) =>
    post<{ points: DiscussionPoint[] }>("/api/discussion-points", { text, argument, aspects }),
  elaborateAspects: (c: Ctx) => post<{ aspects: string[] }>("/api/elaborate-aspects", c),
  elaboratePoints: (c: Ctx, aspects: string[]) => post<{ points: DiscussionPoint[] }>("/api/elaborate-points", { ...c, aspects }),
  drafts: (items: DraftRequestItem[]) =>
    post<{ blocks: { nodeId: string; text?: string; error?: string }[] }>("/api/drafts", { items }),
  counterarguments: (c: Ctx) => post<{ counterarguments: string[] }>("/api/counterarguments", c),
  evidence: (c: Ctx) => post<{ evidence: EvidenceSuggestion[] }>("/api/evidence", c),
  fallacies: (draftText: string, block: string) => post<{ fallacies: Fallacy[] }>("/api/fallacies", { draftText, block }),
  fallacyRevisions: (draftText: string, block: string, fallacies: Fallacy[]) =>
    post<{ revisions: string[] }>("/api/fallacy-revisions", { draftText, block, fallacies }),
  replacementTopics: (c: Ctx) => post<{ topics: string[] }>("/api/replacement-topics", c),
  alternatives: (c: Ctx) => post<{ alternatives: string[] }>("/api/alternatives", c),
  refine: (block: string, instruction: string, history: { instruction: string; text: string }[]) =>
    post<{ text: string }>("/api/refine", { block, instruction, history }),
};
