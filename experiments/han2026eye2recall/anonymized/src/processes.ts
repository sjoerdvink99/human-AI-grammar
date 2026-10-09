// The three processes of design.json, as async functions that report every transformation.
import type {
  Annotation,
  CollectionImage,
  DetectorModel,
  Overlay,
  PatchFeature,
  RegionSelection,
  SessionSummary,
  Turn,
} from "./types.ts";
import { labelPatches, patchFeatures } from "./tools/features.ts";
import { scorePatch, trainDetector } from "./tools/train.ts";
import { extractRegions } from "./tools/detect.ts";
import { loadPixels, renderOverlay } from "./tools/canvas.ts";
import { selectNextImage, selectStudyImage } from "./tools/select.ts";
import {
  appendTurns,
  composeFollowUpPrompt,
  composeIntroPrompt,
  composeQuestionPrompt,
  composeSummaryPrompt,
} from "./tools/compose.ts";
import { generate, parseSummary, speak } from "./api.ts";

export type Report = (key: string, label: string, status: "running" | "done" | "error", detail?: string) => void;

async function step<T>(report: Report, key: string, label: string, fn: () => Promise<T> | T, detail?: (v: T) => string) {
  report(key, label, "running");
  try {
    const v = await fn();
    report(key, label, "done", detail?.(v));
    return v;
  } catch (e) {
    report(key, label, "error", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

// ---------------------------------------------------------------- process 1
export interface Process1Result {
  r3: PatchFeature[];
  r4: DetectorModel;
  r5: CollectionImage;
  r6: PatchFeature[];
  r7: RegionSelection[];
  r8: Overlay;
}

export async function runProcess1(
  r1: CollectionImage[],
  r2: Annotation[],
  studied: string[],
  r24: CollectionImage | null,
  report: Report,
): Promise<Process1Result> {
  const annotatedIds = new Set(r2.map((a) => a.imageId));
  const r3 = await step(report, "p1.extract1", "[tool_1 extract] r1* + r2 → r3*", async () => {
    const out: PatchFeature[] = [];
    for (const img of r1.filter((i) => annotatedIds.has(i.id))) {
      out.push(...labelPatches(patchFeatures(await loadPixels(img), img.id), r2));
    }
    if (!out.length) throw new Error("No annotated images. Draw boxes on at least one image.");
    return out;
  }, (v) => `${v.length} patches, ${v.filter((p) => p.label === 1).length} inside annotations`);

  const r4 = await step(report, "p1.train", "[tool_1 train] r3* → r4", () => trainDetector(r3),
    (m) => `train accuracy ${(m.metrics.accuracy * 100).toFixed(1)}%, recall ${(m.metrics.recall * 100).toFixed(0)}%`);

  const r5 = await step(report, "p1.select", "[tool_2 select] r1* → r5", () => {
    const s = selectStudyImage(r1, r2, studied, r24?.id);
    if (!s) throw new Error("collection is empty");
    return s;
  }, (v) => v.name);

  const r6 = await step(report, "p1.extract2", "[tool_1 extract] r5 + r4 → r6*", async () =>
    patchFeatures(await loadPixels(r5), r5.id).map((p) => ({ ...p, score: scorePatch(r4, p.f) })),
    (v) => `${v.length} patches scored`);

  const r7 = await step(report, "p1.extract3", "[tool_2 extract] r6* → r7*", () => extractRegions(r6, r4.threshold),
    (v) => `${v.length} region(s)`);

  const r8 = await step(report, "p1.translate", "[tool_2 translate] r7* + r5 → r8", () => renderOverlay(r5, r6, r7),
    () => "overlay rendered");

  return { r3, r4, r5, r6, r7, r8 };
}

// ---------------------------------------------------------------- process 2
export interface TutorUtterance {
  id: string; // r10_1, r13_1, r19_n
  text: string;
  audioId: string; // r11_1, r14_1, r20_n
  audioUrl: string | null;
}

/** r5 + r8 → r9 → r10 → r11 → r12 → r13 → r14 */
export async function runProcess2Opening(
  r5: CollectionImage,
  r8: Overlay,
  collectionName: string,
  report: Report,
  onUtterance: (u: TutorUtterance) => Promise<void>,
) {
  const r9 = await step(report, "p2.compose9", "[tool_2 compose] r5 + r8 → r9", () =>
    composeIntroPrompt(r5, r8, collectionName));
  const r10 = await step(report, "p2.gen10", "[model_1 generate]~ r9 → r10", async () => (await generate(r9)).text);
  const r11 = await step(report, "p2.tts11", "[model_2 translate] r10 → r11", () => speak(r10),
    (u) => (u ? "audio synthesized" : "browser speech fallback"));
  await onUtterance({ id: "r10_1", text: r10, audioId: "r11_1", audioUrl: r11 });

  const r12 = await step(report, "p2.compose12", "[tool_2 compose] r5 + r8 → r12", () =>
    composeQuestionPrompt(r5, r8, collectionName));
  const r13 = await step(report, "p2.gen13", "[model_1 generate]~ r12 → r13", async () => (await generate(r12)).text);
  const r14 = await step(report, "p2.tts14", "[model_2 translate] r13 → r14", () => speak(r13),
    (u) => (u ? "audio synthesized" : "browser speech fallback"));
  const question: TutorUtterance = { id: "r13_1", text: r13, audioId: "r14_1", audioUrl: r14 };
  await onUtterance(question);
  return { r10, r13, question };
}

/**
 * The human answer (r15_n, r16_n) is gathered by the UI. This runs
 *   r16_n → [tool_2 compose] → r17 → [tool_2 compose] → r18 → [model_1 generate]~ → r19 → [model_2 translate] → r20
 * and returns to the state where the learner answers again (the loop).
 */
export async function runProcess2Round(
  r17: Turn[],
  lastTutor: TutorUtterance,
  r16: string,
  r15AudioUrl: string | null,
  round: number,
  r5: CollectionImage,
  r8: Overlay,
  collectionName: string,
  report: Report,
  onTranscript: (t: Turn[]) => void,
  onUtterance: (u: TutorUtterance) => Promise<void>,
) {
  const next17 = await step(report, `p2.compose17.${round}`, `[tool_2 compose] r16_${round} → r17`, () =>
    appendTurns(
      r17,
      { speaker: "tutor", text: lastTutor.text, source: lastTutor.id },
      { speaker: "learner", text: r16, source: `r16_${round}`, audioUrl: r15AudioUrl ?? undefined },
    ), (t) => `${t.length} turns`);
  onTranscript(next17);
  const r18 = await step(report, `p2.compose18.${round}`, "[tool_2 compose] r17 + r5 + r8 → r18", () =>
    composeFollowUpPrompt(next17, r5, r8, collectionName));
  const r19 = await step(report, `p2.gen19.${round}`, `[model_1 generate]~ r18 → r19_${round}`, async () =>
    (await generate(r18)).text);
  const r20 = await step(report, `p2.tts20.${round}`, `[model_2 translate] r19_${round} → r20_${round}`, () => speak(r19),
    (u) => (u ? "audio synthesized" : "browser speech fallback"));
  const u: TutorUtterance = { id: `r19_${round}`, text: r19, audioId: `r20_${round}`, audioUrl: r20 };
  await onUtterance(u);
  return { r17: next17, utterance: u };
}

// ---------------------------------------------------------------- process 3
export async function runProcess3(
  r17: Turn[],
  r5: CollectionImage,
  r1: CollectionImage[],
  r2: Annotation[],
  studied: string[],
  collectionName: string,
  report: Report,
  onUtterance: (u: TutorUtterance) => Promise<void>,
): Promise<{ r22: SessionSummary; r23: string | null; r24: CollectionImage | undefined }> {
  const annotatedIds = [...new Set(r2.map((a) => a.imageId))];
  const r21 = await step(report, "p3.compose21", "[tool_2 compose] r17 + r5 + r1* → r21", () =>
    composeSummaryPrompt(r17, r5, r1, collectionName, studied, annotatedIds));
  const r22 = await step(report, "p3.gen22", "[model_1 generate]~ r21 → r22", async () =>
    parseSummary((await generate(r21)).json));
  const spoken = `${r22.summary} ${r22.reason}`.trim();
  const r23 = await step(report, "p3.tts23", "[model_2 translate] r22 → r23", () => speak(spoken),
    (u) => (u ? "audio synthesized" : "browser speech fallback"));
  const r24 = await step(report, "p3.select24", "[tool_2 select] r22 + r1* → r24", () =>
    selectNextImage(r1, r22.nextImageId, r5.id, studied, r2),
    (v) => (v ? v.name : "no other image"));
  await onUtterance({ id: "r22_1", text: spoken, audioId: "r23_1", audioUrl: r23 });
  return { r22, r23, r24 };
}
