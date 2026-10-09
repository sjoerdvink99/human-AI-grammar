# PLAN — System X (language-augmented, agent-assisted video editor)

Source: `design.json` (15 processes, no representation descriptions, no references, no images).
Per the experiment's instructions, this plan is not confirmed with the user. The recommended defaults below were taken.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express + TypeScript (run with `tsx`) |
| Frontend | React 18 + Vite + TypeScript, plain CSS |
| Model provider | Local `claude` CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed from env), behind `callModel()` in `server/llm.ts` |
| Embeddings (model_4) | `embed()` in `server/llm.ts`, also swappable. The Claude CLI has no embedding endpoint, so the default is a local 1536-dim hashed n-gram embedding (see NOTES.md) |
| Video tool (tool_1 frame sampling, tool_3 synthesis) | `ffmpeg-static` npm binary (ffmpeg is not installed on the system; durations are parsed from `ffmpeg -i`) |
| Vector store (tool_2) | Small JSON-persisted cosine-similarity store, `server/vectorStore.ts` |
| Persistence | `data/` folder: footage, frames, `db.json` (videos, narrations, captions), `vectors.json`, `timeline.json` |
| Tests | `vitest` for deterministic tools (vector store, plan parsing, storyboard validation, trim validation, timeline ops) |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| footage | `Video.file` (mp4 on disk)* | uploaded source videos | `server/store.ts`, `data/footage/` |
| sampled_frames | `Frame[]` jpg per second | 1 fps frames, 320px wide | `server/preprocess.ts`, `data/frames/<id>/` |
| frame_captions | `string[]` per video | one caption per sampled frame, timestamped by index | `server/preprocess.ts` |
| visual_narrations | `{title, summary}` per video | semantic title + summary | `server/preprocess.ts` |
| video_ids | `number` per video | incrementing integer | `server/store.ts` |
| gallery | `Gallery {order:number[], ranked:boolean, query?}` | order of video cards + metadata | `server/store.ts`, `client/src/Gallery.tsx` |
| video_embeddings | `number[1536]` per video | embedding of `title + summary` | `server/llm.ts embed()` |
| video_vector_store | `VectorStore` | id → vector, cosine ranking | `server/vectorStore.ts` |
| planning_preamble / overview_preamble / brainstorming_preamble / storyboarding_preamble / trimming_preamble | `string` constants | instructions | `server/prompts.ts` |
| conversation_history | `ChatMessage[]` | user, agent plan, action results | `server/agent.ts`, `client/src/Chat.tsx` |
| editing_command | `string` | user's chat command | `client/src/Chat.tsx` |
| planning_prompt | `string` | preamble + last 10 history messages + command / revision | `server/agent.ts composePlanningPrompt` |
| editing_goal, action_plan | `{goal:string, actions:{action, context}[]}` | plan proposed by model_2 | `server/agent.ts` |
| plan_revision | `string` | user's change request on a plan | `client/src/Chat.tsx` |
| next_action | `PlanAction` | first unexecuted action | `server/agent.ts` |
| action_approval | `'approve' \| 'revise' \| 'cancel'` | buttons on the action card | `client/src/Chat.tsx` |
| function_call | `{name: overview\|brainstorm\|retrieve\|storyboard, arguments}` | validated against a schema | `server/agent.ts` |
| action_result_message | `string` | rendered in chat | `server/functions.ts` |
| overview_prompt / footage_overview | `string` | themed grouping of titles | `server/functions.ts` |
| brainstorming_prompt / video_ideas | `{title, description, videoIds, rationale}[]` | concept cards | `server/functions.ts` |
| retrieval_query / query_embedding / ranked_videos | `string` / `number[]` / `{id, score}[]` | retrieval | `server/functions.ts` |
| selected_video_ids | `number[]` | gallery checkbox selection | `client/src/Gallery.tsx` |
| timeline | `Timeline {clips: {videoId, start, end}[]}` + undo history | the edited sequence | `server/timeline.ts`, `client/src/Timeline.tsx` |
| timeline_narrations / timeline_video_ids | narrations of timeline clips | storyboard input | `server/functions.ts` |
| storyboarding_prompt / storyboard_response / storyboard / storyboard_video_order | `{scenes:{videoId, description}[], order:number[]}` | validated: order is restricted to timeline IDs, missing IDs appended | `server/functions.ts` |
| selected_clip_id | `number` | double-clicked clip | `client/src/TrimWindow.tsx` |
| clip_frames / clip_frame_captions | frames & captions of that clip | trimming window content | `client/src/TrimWindow.tsx`, `server/trim.ts` |
| trimming_command / trimming_prompt / trimming_response | `string` / `string` / `{startFrame, endFrame, rationale}` | validated to be in range with start ≤ end | `server/trim.ts` |
| trim_bounds | `{start, end}` (frame indices = seconds) | shown by dimming frames | `client/src/TrimWindow.tsx` |
| trimming_rationale | `string` | shown in the trimming window | `client/src/TrimWindow.tsx` |
| removed_video_ids | `number[]` | clip selection on the timeline | `client/src/Timeline.tsx` |
| undo_command | button / Ctrl+Z | | `client/src/Timeline.tsx` |
| preview_command / edited_video | button / mp4 | synthesized preview | `server/synth.ts`, `client/src/Preview.tsx` |

## Transformations

| # | Step | Actor op | Code |
| --- | --- | --- | --- |
| 1 | sample frames | tool_1 extract | `preprocess.ts sampleFrames` (ffmpeg fps=1) |
| 1 | caption frames | model_1 generate~ | `preprocess.ts captionFrames` → `callModel({role:'vision'})`, batches of 12 frames, Read tool on frame dir |
| 1 | title + summary | model_2 generate~ | `preprocess.ts narrate` → `callModel({role:'llm'})` |
| 1 | assign IDs | tool_1 assign | `store.ts addVideo` |
| 1 | compose gallery | tool_1 compose | `store.ts getGallery`, `Gallery.tsx` (title, duration, summary on hover) |
| 2 | embed | model_4 translate | `llm.ts embed` |
| 2 | store | tool_2 compose | `vectorStore.ts upsert` |
| 3 | enter command | human specify | `Chat.tsx` input |
| 3 | compose planning prompt | tool_1 compose | `agent.ts composePlanningPrompt` |
| 3 | plan | model_2 generate~ | `agent.ts plan` |
| 3 | request revision (loop) | human specify → tool_1 compose | `Chat.tsx` "Revise plan" → `agent.ts plan` with revision |
| 4 | next action | tool_1 extract | `agent.ts nextAction` |
| 4 | approve | human specify | `Chat.tsx` Approve / Revise / Cancel |
| 4 | to function call | model_3 translate~ | `agent.ts toFunctionCall` → `callModel({role:'function'})` |
| 4 | execute | tool_1 execute | `functions.ts execute` |
| 4 | append result (loop) | tool_1 modify | `agent.ts` pushes to conversation history and advances plan |
| 5 | overview | tool_1 compose, model_2 generate~ | `functions.ts overview` |
| 6 | brainstorm | tool_1 compose, model_2 generate~ | `functions.ts brainstorm` |
| 7 | retrieve | tool_1 extract, model_4 translate, tool_2 match, tool_1 modify | `functions.ts retrieve` |
| 8 | select & add | human select, tool_1 modify | `Gallery.tsx`, `timeline.ts add` |
| 9 | storyboard | tool_1 extract, compose, model_2 generate~, tool_1 extract, modify | `functions.ts storyboard` |
| 10 | drag & drop | human modify | `Timeline.tsx`, `timeline.ts reorder` |
| 11 | trim with language | human select (dbl-click), tool_1 extract, human specify, tool_1 compose, model_2 extract~, tool_1 extract, tool_1 modify | `TrimWindow.tsx`, `trim.ts` |
| 12 | manual trim | human select (click frames), tool_1 modify | `TrimWindow.tsx`, `timeline.ts setTrim` |
| 13 | remove clips | human select, tool_1 modify | `Timeline.tsx`, `timeline.ts remove/clear` |
| 14 | undo | human specify, tool_1 modify | `Timeline.tsx`, `timeline.ts undo` |
| 15 | synthesize & preview | human specify, tool_3 execute | `Preview.tsx`, `synth.ts` (ffmpeg trim + concat) |

## Images
The design lists no images.

## Open choices and defaults taken
- Layout: three panels. Gallery on the left (main area), agent chat on the right, timeline across the bottom, and preview in a modal.
- Model roles: model_1 = `sonnet` with the Read tool limited to the frames directory; model_2 = `sonnet`; model_3 = `haiku` with a strict JSON schema (function calling); model_4 = local hashed embedding. All are configurable through env vars.
- Preprocessing starts automatically after upload and runs in the background, and the gallery polls for status.
- Single user, single project, with state persisted on disk.
- No steps were added beyond the design.
