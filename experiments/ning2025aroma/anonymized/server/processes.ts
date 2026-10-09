// Model operations for processes 2–6. One prompt per operation, built only from the
// representations present in the state that precedes it in design.json.
import { z } from "zod";
import { callModel } from "./model.ts";
import { segmentLine } from "./tools/tool1.ts";
import type { HistoryMatch } from "./tools/tool6.ts";
import {
  ClipSelectionSchema,
  EvaluationSchema,
  QuestionTypes,
  RefinementTypes,
  type ClipSelection,
  type Evaluation,
  type QuestionType,
  type RefinementType,
  type Session,
  type VideoIndex,
} from "./types.ts";

const indexText = (r7: VideoIndex) => `Video "${r7.title}" (${r7.duration.toFixed(0)}s).\n${r7.segments.map(segmentLine).join("\n")}`;

const sessionText = (r9: Session, r7: VideoIndex) => {
  const cur = r9.currentSegment != null ? r7.segments[r9.currentSegment] : null;
  const lastChecks = r9.progress.slice(-3).map((p) => `- ${p.at}: ${p.evaluation.status} at segment ${p.evaluation.segmentIndex}: ${p.evaluation.matches}`);
  return [
    cur ? `Last known position: segment ${cur.index}.` : "Position unknown (no check-ins yet).",
    lastChecks.length ? `Recent check-ins:\n${lastChecks.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
};

// ---------------- Process 2 ----------------

/** [model_3 extract]~ : r8 (workspace snapshot) → r10 (scene description). State also holds r7 and r9_1. */
export async function describeScene(r8ImagePath: string, r7: VideoIndex, r9: Session, note?: string): Promise<string> {
  const out = await callModel({
    role: "model_3",
    op: "model_3 extract",
    images: [r8ImagePath],
    schema: z.object({ description: z.string().min(1) }),
    prompt:
      `The image is a snapshot of the person's workspace right now, while they follow the video "${r7.title}".` +
      (note ? ` They added: "${note}".` : "") +
      `\nDescribe, in 2–4 sentences, what is in front of them and the state of the work: which objects/ingredients/tools are present, ` +
      `what has visibly been done, and where things are relative to the person (left, right, front). Only report what is visible.`,
  });
  return out.description;
}

/** [model_3 evaluate]: r7 + r10 + r9_1 → r11 (progress judgement, validated against the index). */
export async function evaluateProgress(r7: VideoIndex, r10: string, r9: Session): Promise<Evaluation> {
  const out = await callModel({
    role: "model_3",
    op: "model_3 evaluate",
    schema: EvaluationSchema,
    prompt:
      `${indexText(r7)}\n\n${sessionText(r9, r7)}\n\nWhat the person's workspace shows now: ${r10}\n\n` +
      `Judge which video segment the person's work corresponds to (segmentIndex, -1 if they have not started), ` +
      `the status (not_started, in_progress, completed = the whole task is finished, off_track = their work deviates from the video), ` +
      `"matches": one sentence on how their work compares to that segment, "issues": concrete problems (empty if none), ` +
      `and "suggestion": the single most useful next action.`,
  });
  // enforce: segmentIndex must refer into r7
  if (out.segmentIndex < -1 || out.segmentIndex >= r7.segments.length) out.segmentIndex = Math.max(-1, Math.min(r7.segments.length - 1, out.segmentIndex));
  return out;
}

/** [model_4 generate]~ : r10 + r9_2 → r12 (spoken feedback). */
export async function generateFeedback(r10: string, r9: Session, r7: VideoIndex): Promise<string> {
  const last = r9.progress.at(-1)!;
  const seg = r7.segments[last.evaluation.segmentIndex];
  const nextSeg = r7.segments[last.evaluation.segmentIndex + 1];
  const out = await callModel({
    role: "model_4",
    op: "model_4 generate (feedback)",
    schema: z.object({ feedback: z.string().min(1) }),
    prompt:
      `What their workspace shows: ${r10}\n` +
      `Session record — latest judgement: status ${last.evaluation.status}; ${last.evaluation.matches}; ` +
      `issues: ${last.evaluation.issues.join("; ") || "none"}; suggestion: ${last.evaluation.suggestion}.\n` +
      (seg ? `They appear to be at: ${segmentLine(seg)}\n` : "") +
      (nextSeg ? `Next in the video: ${segmentLine(nextSeg)}\n` : "") +
      `Previous check-ins: ${r9.progress.length - 1}.\n\n` +
      `Speak to the person in 1–3 short sentences: confirm what is going well, flag any issue first if there is one, and say what to do next.`,
  });
  return out.feedback;
}

// ---------------- Process 3 ----------------

/** [model_4 assign]: r15 (+ r7, r10, r9_2) → r16 question type from a fixed set. */
export async function classifyQuestion(r15: string, r7: VideoIndex): Promise<QuestionType> {
  const out = await callModel({
    role: "model_4",
    op: "model_4 assign (question)",
    schema: z.object({ type: z.enum(QuestionTypes) }),
    prompt:
      `A person following the video "${r7.title}" asked: "${r15}".\nClassify the question:\n` +
      `- video_content: what the video says or shows (quantities, techniques, explanations)\n` +
      `- visual_detail: something only visible on screen or in their own workspace (colors, positions, what something looks like)\n` +
      `- my_progress: whether they are doing it right / how far along they are\n` +
      `- next_step: what to do next\n` +
      `- general: anything else`,
  });
  return out.type;
}

/** [model_4 generate]~ : r18 (composed prompt) → r19 (answer). Uses nothing but r18. */
export async function answerFromPrompt(r18: string): Promise<string> {
  const out = await callModel({ role: "model_4", op: "model_4 generate (answer)", schema: z.object({ answer: z.string().min(1) }), prompt: r18 });
  return out.answer;
}

// ---------------- Process 4 ----------------

/** [model_4 assign]: r22 (+ r19_1) → r23 refinement type from a fixed set. */
export async function classifyRefinement(r22: string, r19: string): Promise<RefinementType> {
  const out = await callModel({
    role: "model_4",
    op: "model_4 assign (refinement)",
    schema: z.object({ type: z.enum(RefinementTypes) }),
    prompt:
      `The assistant just said: "${r19}"\nThe person responded: "${r22}"\n` +
      `Which change do they want to the answer? shorter, more_detail, simpler (plainer words), rephrase, repeat (say it again unchanged), ` +
      `correct (they point out it is wrong or doesn't match what they have).`,
  });
  return out.type;
}

/** [model_4 modify]~ : r19_1 + r22 + r23 (+ r9_3) → r19_2. */
export async function modifyAnswer(r19: string, r22: string, r23: RefinementType, r9: Session): Promise<string> {
  if (r23 === "repeat") return r19; // repeating needs no regeneration
  const lastScene = r9.progress.at(-1)?.sceneDescription;
  const out = await callModel({
    role: "model_4",
    op: "model_4 modify",
    schema: z.object({ answer: z.string().min(1) }),
    prompt:
      `Your previous spoken answer: "${r19}"\nThe person said: "${r22}"\nRequested change: ${r23}.\n` +
      (lastScene ? `Latest view of their workspace: ${lastScene}\n` : "") +
      `Rewrite the answer accordingly. Keep it suitable for speech. Do not add facts that were not in the previous answer unless the change is "more_detail" or "correct".`,
  });
  return out.answer;
}

// ---------------- Process 5 ----------------

/** [model_4 generate]~ : r26 + r27 → r28 (answer about session history). */
export async function answerHistory(r26: string, r27: HistoryMatch): Promise<string> {
  const out = await callModel({
    role: "model_4",
    op: "model_4 generate (history)",
    schema: z.object({ answer: z.string().min(1) }),
    prompt:
      `The person asks about earlier in this session: "${r26}"\n` +
      `Matching entries from the session log (oldest first):\n` +
      (r27.entries.length ? r27.entries.map((e) => `- [${e.at}] (${e.kind}) ${e.text}`).join("\n") : "(the log is empty)") +
      `\n\nAnswer in 1–3 spoken sentences using only these entries. Refer to times relatively (e.g. "a few minutes ago") when possible.`,
  });
  return out.answer;
}

// ---------------- Process 6 ----------------

/** [model_4 match]: r31 + r7 → r32 (clip selection), validated to lie inside the video. */
export async function locateClip(r31: string, r7: VideoIndex): Promise<ClipSelection> {
  const out = await callModel({
    role: "model_4",
    op: "model_4 match",
    schema: ClipSelectionSchema,
    prompt:
      `${indexText(r7)}\n\nThe person asked to be shown: "${r31}".\n` +
      `Pick the contiguous part of the video that best answers the request. Return start and end in seconds (use segment boundaries), ` +
      `the segment indices it covers, and "reason": one spoken sentence telling the person what this clip shows.`,
  });
  const start = Math.max(0, Math.min(out.start, r7.duration));
  let end = Math.max(0, Math.min(out.end, r7.duration));
  if (end <= start) end = Math.min(r7.duration, start + 10);
  return { ...out, start, end, segmentIndices: out.segmentIndices.filter((i) => i >= 0 && i < r7.segments.length) };
}
