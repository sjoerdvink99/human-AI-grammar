import type { AssessedInsight, FunctionCall, InsightType, TextInsight, ViewId } from "../../shared/types.ts";

export type StageStatus = "pending" | "running" | "done" | "error";
export interface Stage {
  label: string; // includes the design operation, e.g. "model select → function_calls"
  status: StageStatus;
}

/** Items shown in the assistant (chat) panel. */
export type ChatItem =
  | { id: string; kind: "selection"; text: string; count: number }
  | { id: string; kind: "progress"; runId: number; stages: Stage[] }
  | { id: string; kind: "assessed"; calls: FunctionCall[]; insights: AssessedInsight[] }
  | { id: string; kind: "questions"; runId: number; types: InsightType[]; questions: string[]; chosen?: string; stale?: boolean }
  | { id: string; kind: "textInsights"; question: string; insights: TextInsight[] }
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "answer"; question: string; answer: string; sources: number[]; view: ViewId }
  | { id: string; kind: "info"; text: string }
  | { id: string; kind: "error"; text: string; retry?: () => void };

let n = 0;
export const chatId = () => `c${++n}`;
