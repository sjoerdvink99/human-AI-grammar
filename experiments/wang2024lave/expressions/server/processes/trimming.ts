// Process 11: selected clip → clip frames + captions → trimming command → [model_2 extract]~ → trim bounds + rationale.
import { callModel } from "../model.ts";
import { getVideo } from "../library.ts";
import { TRIMMING_PREAMBLE, composeTrimmingPrompt } from "../prompts.ts";
import { validateTrim } from "../validate.ts";
import type { TrimResult } from "../../shared/types.ts";

export async function trimClip(videoId: number, command: string): Promise<TrimResult> {
  const v = getVideo(videoId);
  if (!v) throw new Error("unknown video");
  // tool_1 extract → clip_frames_1 + clip_frame_captions_1
  const captions = v.frames.map((f) => ({ time: f.time, caption: f.caption }));
  const out = await callModel<unknown>({
    role: "model_2",
    system: TRIMMING_PREAMBLE,
    prompt: composeTrimmingPrompt(v.duration, captions, command),
    schema: {
      type: "object",
      properties: { start: { type: "number" }, end: { type: "number" }, rationale: { type: "string" } },
      required: ["start", "end", "rationale"],
    },
  });
  return validateTrim(out, v.duration); // tool_1 extract → trim_bounds_1 + trimming_rationale_1
}
