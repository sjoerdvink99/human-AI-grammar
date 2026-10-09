/** Process 11 (Trim Clip with Language). */
import { callModel } from './llm.js';
import { TRIMMING_PREAMBLE } from './prompts.js';
import { getVideo } from './store.js';
import { timeline } from './state.js';
import { clampBounds } from './timeline.js';

export interface TrimResult {
  startFrame: number;
  endFrame: number;
  rationale: string;
}

const trimSchema = {
  type: 'object',
  properties: {
    startFrame: { type: 'integer' },
    endFrame: { type: 'integer' },
    rationale: { type: 'string' },
  },
  required: ['startFrame', 'endFrame', 'rationale'],
};

/** tool_1 compose → trimming_prompt_1 */
export function composeTrimmingPrompt(clipFrameCaptions: string[], trimmingCommand: string) {
  return `${TRIMMING_PREAMBLE}\n\nFrame captions:\n${clipFrameCaptions
    .map((c, i) => `frame ${i}: ${c}`)
    .join('\n')}\n\nTrimming command: ${trimmingCommand}`;
}

/** tool_1 extract → trim_bounds_1 + trimming_rationale_1, validated against the clip. */
export function parseTrimResponse(raw: any, frameCount: number): TrimResult {
  const s = Number(raw?.startFrame);
  const e = Number(raw?.endFrame);
  if (!Number.isFinite(s) || !Number.isFinite(e)) throw new Error(`Invalid trimming response: ${JSON.stringify(raw)}`);
  const b = clampBounds(s, e, frameCount);
  return { ...b, rationale: String(raw?.rationale ?? '').trim() };
}

export async function trimWithLanguage(selectedClipId: number, trimmingCommand: string) {
  const clip = timeline.current.clips.find((c) => c.videoId === selectedClipId);
  const video = getVideo(selectedClipId);
  if (!clip || !video) throw new Error('That clip is not on the timeline');
  if (!trimmingCommand.trim()) throw new Error('Enter a trimming command');
  // tool_1 extract → clip_frame_captions_1
  const clipFrameCaptions = video.frameCaptions;
  const trimmingPrompt = composeTrimmingPrompt(clipFrameCaptions, trimmingCommand.trim());
  // model_2 extract~ → trimming_response_1
  const trimmingResponse = await callModel({
    role: 'llm',
    system: 'You select segments of video clips. Respond with the requested JSON.',
    prompt: trimmingPrompt,
    schema: trimSchema,
  });
  const result = parseTrimResponse(trimmingResponse, video.frameCount);
  // tool_1 modify → timeline_5
  const tl = timeline.setTrim(selectedClipId, result.startFrame, result.endFrame, video.frameCount, 'Trimmed clip with language');
  return { ...result, timeline: tl };
}
