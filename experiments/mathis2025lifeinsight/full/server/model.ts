// [model generate]~ : snapshot_2 + system_prompt_1 + question_1 -> answer_1
import { callModel, type ModelImage } from "./provider.ts";

export const MAX_ANSWER_WORDS = 60;

export interface GenerateAnswerInput {
  snapshot: ModelImage;     // snapshot_2 (faces already blurred by tool_2)
  systemPrompt: string;     // system_prompt_1
  question: string;         // question_1
}

export async function generateAnswer(input: GenerateAnswerInput, call = callModel): Promise<string> {
  const user =
    `The image is a photo just taken by the wearable camera of a blind or low-vision person. ` +
    `Faces in it may be blurred for privacy; do not speculate about identities.\n\n` +
    `Their question: "${input.question}"\n\n` +
    `Reply with only the spoken answer text — no markdown, no lists, no preamble.`;
  const raw = await call({ system: input.systemPrompt, user, images: [input.snapshot] });
  return validateAnswer(raw);
}

/** answer: "a brief text answer" — enforce brevity and plain speakable text where it is produced. */
export function validateAnswer(raw: string): string {
  let text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`>]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) throw new Error("Model returned an empty answer");
  const words = text.split(" ");
  if (words.length > MAX_ANSWER_WORDS) {
    // Cut at the last sentence end inside the limit, otherwise hard-cut.
    const cut = words.slice(0, MAX_ANSWER_WORDS).join(" ");
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    text = end > 20 ? cut.slice(0, end + 1) : cut + "…";
  }
  return text;
}
