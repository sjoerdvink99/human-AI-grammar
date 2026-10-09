/**
 * The four agent-accessible editing functions (processes 5, 6, 7, 9),
 * executed by tool_1 for a validated function_call_1.
 */
import { callModel, embed } from './llm.js';
import {
  BRAINSTORMING_PREAMBLE,
  OVERVIEW_PREAMBLE,
  STORYBOARDING_PREAMBLE,
} from './prompts.js';
import { getGallery, getVideo, readyVideos, setGallery, Video } from './store.js';
import { timeline, vectorStore } from './state.js';

export type FunctionName = 'overview' | 'brainstorm' | 'retrieve' | 'storyboard';

/** function_call_1 */
export interface FunctionCall {
  name: FunctionName;
  arguments: { query?: string; guidance?: string };
}

export interface VideoIdea {
  title: string;
  description: string;
  videoIds: number[];
  rationale: string;
}

export interface StoryboardScene {
  videoId: number;
  description: string;
}

/** action_result_message_1 plus structured data for rendering. */
export type FunctionResult =
  | { fn: 'overview'; text: string }
  | { fn: 'brainstorm'; text: string; ideas: VideoIdea[] }
  | { fn: 'retrieve'; text: string; query: string; ranked: { id: number; title: string; distance: number }[] }
  | { fn: 'storyboard'; text: string; narrative: string; scenes: StoryboardScene[]; order: number[] };

export async function execute(fc: FunctionCall): Promise<FunctionResult> {
  switch (fc.name) {
    case 'overview':
      return overview();
    case 'brainstorm':
      return brainstorm(fc.arguments.guidance);
    case 'retrieve':
      return retrieve(fc.arguments.query ?? '');
    case 'storyboard':
      return storyboard(fc.arguments.guidance);
  }
}

/** visual_narrations_1 of all gallery videos, as prompt text. */
export function narrationsText(vs: Video[]) {
  return vs.map((v) => `[${v.id}] ${v.title} (${Math.round(v.duration)}s)\n${v.summary}`).join('\n\n');
}

function requireFootage() {
  const vs = readyVideos();
  if (!vs.length) throw new Error('No preprocessed footage in the gallery yet. Upload videos and wait for their narrations.');
  return vs;
}

/* ---------------- Process 5: Overview Footage ---------------- */
export async function overview(): Promise<FunctionResult> {
  const vs = requireFootage();
  // tool_1 compose → overview_prompt_1
  const overviewPrompt = `${OVERVIEW_PREAMBLE}\n\nGallery videos:\n\n${narrationsText(vs)}`;
  // model_2 generate~ → footage_overview_1
  const text = await callModel<string>({ role: 'llm', system: 'You are a helpful video editing assistant.', prompt: overviewPrompt });
  return { fn: 'overview', text: text.trim() };
}

/* ---------------- Process 6: Brainstorm Video Ideas ---------------- */
const ideasSchema = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          videoIds: { type: 'array', items: { type: 'integer' } },
          rationale: { type: 'string' },
        },
        required: ['title', 'description', 'videoIds', 'rationale'],
      },
    },
  },
  required: ['ideas'],
};

export async function brainstorm(guidance?: string): Promise<FunctionResult> {
  const vs = requireFootage();
  const brainstormingPrompt =
    `${BRAINSTORMING_PREAMBLE}\n\nGallery videos:\n\n${narrationsText(vs)}` +
    (guidance?.trim() ? `\n\nCreative guidance from the user: ${guidance.trim()}` : '');
  const res = await callModel<{ ideas: VideoIdea[] }>({
    role: 'llm',
    system: 'You are a helpful video editing assistant.',
    prompt: brainstormingPrompt,
    schema: ideasSchema,
  });
  const valid = new Set(vs.map((v) => v.id));
  const ideas = (res.ideas ?? [])
    .map((i) => ({ ...i, videoIds: [...new Set(i.videoIds)].filter((id) => valid.has(id)) }))
    .filter((i) => i.title && i.description);
  if (!ideas.length) throw new Error('The model returned no usable ideas.');
  return { fn: 'brainstorm', text: `Here are ${ideas.length} video ideas.`, ideas };
}

/* ---------------- Process 7: Retrieve Relevant Videos ---------------- */
export async function retrieve(query: string): Promise<FunctionResult> {
  // tool_1 extract → retrieval_query_1
  const retrievalQuery = query.trim();
  if (!retrievalQuery) throw new Error('The retrieval action has no query.');
  requireFootage();
  // model_4 translate → query_embedding_1 (same embedding model as the index)
  const queryEmbedding = await embed(retrievalQuery);
  // tool_2 match → ranked_videos_1
  const rankedVideos = vectorStore.match(queryEmbedding).filter((r) => getVideo(r.id));
  // tool_1 modify → gallery_2 in relevance order
  const rankedIds = rankedVideos.map((r) => r.id);
  const rest = getGallery().order.filter((id) => !rankedIds.includes(id));
  setGallery({
    order: [...rankedIds, ...rest],
    ranked: true,
    query: retrievalQuery,
    scores: Object.fromEntries(rankedVideos.map((r) => [r.id, 1 - r.distance])),
  });
  const ranked = rankedVideos.map((r) => ({ id: r.id, title: getVideo(r.id)!.title, distance: r.distance }));
  return {
    fn: 'retrieve',
    query: retrievalQuery,
    ranked,
    text: `I sorted the gallery by relevance to "${retrievalQuery}". The most relevant videos are now first.`,
  };
}

/* ---------------- Process 9: Generate and Apply Storyboard ---------------- */
const storyboardSchema = {
  type: 'object',
  properties: {
    narrative: { type: 'string' },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { videoId: { type: 'integer' }, description: { type: 'string' } },
        required: ['videoId', 'description'],
      },
    },
    order: { type: 'array', items: { type: 'integer' } },
  },
  required: ['narrative', 'scenes', 'order'],
};

export async function storyboard(guidance?: string): Promise<FunctionResult> {
  // tool_1 extract → timeline_narrations_1 + timeline_video_ids_1
  const timelineVideoIds = timeline.current.clips.map((c) => c.videoId);
  if (!timelineVideoIds.length) throw new Error('The timeline is empty. Add videos from the gallery before storyboarding.');
  const timelineVideos = timelineVideoIds.map((id) => getVideo(id)).filter((v): v is Video => !!v);
  // tool_1 compose → storyboarding_prompt_1
  const storyboardingPrompt =
    `${STORYBOARDING_PREAMBLE}\n\nTimeline videos:\n\n${narrationsText(timelineVideos)}` +
    (guidance?.trim()
      ? `\n\nNarrative guidance from the user: ${guidance.trim()}`
      : '\n\nNo narrative guidance was given: devise your own narrative.');
  // model_2 generate~ → storyboard_response_1
  const response = await callModel<{ narrative: string; scenes: StoryboardScene[]; order: number[] }>({
    role: 'llm',
    system: 'You are a helpful video editing assistant.',
    prompt: storyboardingPrompt,
    schema: storyboardSchema,
  });
  // tool_1 extract → storyboard_1 + storyboard_video_order_1 (validated against the timeline)
  const order = validateOrder(response.order ?? response.scenes?.map((s) => s.videoId) ?? [], timelineVideoIds);
  const sceneById = new Map((response.scenes ?? []).map((s) => [s.videoId, s.description]));
  const scenes = order.map((id) => ({ videoId: id, description: sceneById.get(id) ?? '' }));
  // tool_1 modify → timeline_3
  timeline.reorder(order, 'Applied storyboard');
  return {
    fn: 'storyboard',
    narrative: response.narrative ?? '',
    scenes,
    order,
    text: 'I reordered the timeline to follow this storyboard.',
  };
}

/** Keep only timeline IDs, drop duplicates, append any the model left out. */
export function validateOrder(order: number[], timelineIds: number[]): number[] {
  const allowed = new Set(timelineIds);
  const out: number[] = [];
  for (const id of order) if (allowed.has(id) && !out.includes(id)) out.push(id);
  for (const id of timelineIds) if (!out.includes(id)) out.push(id);
  return out;
}
