// model_1 modify (process 1): initial_prompt → prompt (a refined text-to-image prompt).
import { z } from "zod";
import { callModel } from "./provider.ts";
import { splitSegments } from "../../shared/prompt.ts";

const RefineOutput = z.object({ prompt: z.string().min(3).max(600) });

const SYSTEM = `You are a prompt-refinement model for a text-to-image generator.
Rewrite the user's rough prompt into an effective prompt WITHOUT changing what they asked for.
Format: a short subject phrase first, then comma-separated style modifiers (art medium, artist-style or genre,
lighting, colour/mood, quality, camera). Use 5-10 modifiers that commonly improve image quality.
Keep every concrete element of the user's subject. Output only the JSON object.`;

export async function refinePrompt(initialPrompt: string, popularModifiers: string[]): Promise<string> {
  const out = await callModel({
    role: "model_1",
    system: SYSTEM,
    prompt: `Rough prompt: ${initialPrompt}\n\nModifiers that are popular in a large prompt gallery (use where fitting, not required): ${popularModifiers.slice(0, 40).join("; ")}`,
    schema: RefineOutput,
    timeoutMs: 120_000,
  });
  const prompt = splitSegments(out.prompt.replace(/\s+/g, " ")).join(", ");
  if (!prompt) throw new Error("model_1 returned an empty prompt");
  return prompt;
}
