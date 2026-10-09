// [model assign]: intent recognition classifier. transcripts → speech_labels.
import { callModel, extractJson } from "./model.ts";
import { UNKNOWN, type SpeechCategory, type SpeechLabel, type Transcript } from "../shared/types.ts";

export const REVIEW_THRESHOLD = 0.6;

const SYSTEM = `You are an intent recognition classifier inside a robot-programming tool.
A designer acts out a human-robot interaction and speaks lines for either the HUMAN or the ROBOT.
Assign each utterance exactly one intent category from the provided list.
If no category fits, answer "${UNKNOWN}". Do not invent categories.
Report a confidence between 0 and 1 for each answer.
Reply with JSON only, no prose: {"labels":[{"id":"<utterance id>","category":"<name>","confidence":0.0,"rationale":"<max 12 words>"}]}`;

export function buildPrompt(transcripts: Transcript[], categories: SpeechCategory[]): string {
  const cats = categories.map((c) => `- ${c.name}: ${c.description}`).join("\n");
  const utts = transcripts
    .map((t) => `{"id":${JSON.stringify(t.utteranceId)},"speaker":"${t.speaker.toUpperCase()}","text":${JSON.stringify(t.text)}}`)
    .join("\n");
  return `Intent categories:\n${cats}\n- ${UNKNOWN}: none of the above fits\n\nUtterances:\n${utts}`;
}

/** Validates the model output against the category set; anything outside it becomes `unknown`. */
export function validateLabels(raw: unknown, transcripts: Transcript[], categories: SpeechCategory[]): SpeechLabel[] {
  const allowed = new Set(categories.map((c) => c.name));
  const list: any[] = Array.isArray((raw as any)?.labels) ? (raw as any).labels : Array.isArray(raw) ? (raw as any) : [];
  const byId = new Map(list.map((l) => [String(l?.id), l]));
  return transcripts.map((t) => {
    const l = byId.get(t.utteranceId);
    let category = typeof l?.category === "string" ? l.category.trim().toLowerCase() : UNKNOWN;
    let confidence = Number(l?.confidence);
    if (!Number.isFinite(confidence)) confidence = 0;
    confidence = Math.max(0, Math.min(1, confidence));
    if (!allowed.has(category)) {
      category = UNKNOWN;
    }
    const empty = t.text.trim().length === 0;
    return {
      utteranceId: t.utteranceId,
      category: empty ? UNKNOWN : category,
      confidence: empty ? 0 : confidence,
      needsReview: empty || category === UNKNOWN || confidence < REVIEW_THRESHOLD,
      source: "model",
      rationale: empty ? "empty transcript" : typeof l?.rationale === "string" ? l.rationale.slice(0, 120) : undefined,
    };
  });
}

export async function classifyUtterances(transcripts: Transcript[], categories: SpeechCategory[]): Promise<SpeechLabel[]> {
  const nonEmpty = transcripts.filter((t) => t.text.trim());
  if (nonEmpty.length === 0) return validateLabels({ labels: [] }, transcripts, categories);
  const reply = await callModel({ system: SYSTEM, prompt: buildPrompt(nonEmpty, categories) });
  let raw: unknown;
  try {
    raw = extractJson(reply);
  } catch {
    raw = { labels: [] }; // unparseable output → everything flagged for human review
  }
  return validateLabels(raw, transcripts, categories);
}
