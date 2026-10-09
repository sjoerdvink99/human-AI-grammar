import { useEffect, useState } from "react";
import type { Session } from "../shared/schemas";

export const STAGES = [
  { key: "setup", title: "Image & task", reps: "r1 r2 r3" },
  { key: "elements", title: "Elements", reps: "r4" },
  { key: "facts", title: "Facts", reps: "r5" },
  { key: "insights", title: "Insights", reps: "r6" },
  { key: "drafts", title: "Drafts", reps: "r7" },
  { key: "criteria", title: "Criteria", reps: "r8 r9 r10" },
  { key: "scores", title: "Scores", reps: "r11" },
  { key: "grounding", title: "Grounding", reps: "r12" },
  { key: "final", title: "Final report", reps: "r13 r14" },
] as const;

export const emptySession = (): Session => ({
  imageId: null,
  imageUrl: null,
  task: "",
  guidelines: [
    { id: "g1", title: "Lead with the main point", text: "Start with the single most important takeaway." },
    { id: "g2", title: "Be accurate", text: "Only state what can be seen in the image." },
    { id: "g3", title: "Be concise", text: "Prefer short sentences and avoid redundancy." },
  ],
  elements: [],
  facts: [],
  insights: [],
  drafts: [],
  evalGoal: "",
  criteria: [],
  criteriaHistory: [],
  criteriaFeedback: "",
  scores: [],
  groundingChecks: [],
  revisions: [],
  finalReport: [],
  stage: 0,
});

/** Fields produced at or after each stage; re-running a step clears everything downstream. */
const DOWNSTREAM: (keyof Session)[][] = [
  [],
  ["elements"],
  ["facts"],
  ["insights"],
  ["drafts"],
  ["criteria", "criteriaHistory", "criteriaFeedback"],
  ["scores"],
  ["groundingChecks"],
  ["revisions", "finalReport"],
];

export function clearFrom(s: Session, stage: number): Session {
  const blank = emptySession();
  const next = { ...s } as Record<string, unknown>;
  for (let i = stage; i < DOWNSTREAM.length; i++) for (const k of DOWNSTREAM[i]) next[k] = blank[k];
  return next as unknown as Session;
}

const KEY = "system-x-session";

export function useSession() {
  const [session, setSession] = useState<Session>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { ...emptySession(), ...JSON.parse(raw) } : emptySession();
    } catch {
      return emptySession();
    }
  });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(session)), [session]);
  return [session, setSession] as const;
}

/** Highest stage whose inputs exist. */
export function reachable(s: Session): number {
  if (s.finalReport.length) return 8;
  if (s.groundingChecks.length) return 7;
  if (s.scores.length) return 6;
  if (s.drafts.length) return 5; // criteria stage opens once drafts exist
  if (s.insights.length) return 3;
  if (s.facts.length) return 2;
  if (s.facts.length === 0 && s.elements.length) return 1;
  return 0;
}
