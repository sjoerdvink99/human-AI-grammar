# Plan — "System X": agent-assisted video editor

The design has 15 processes and no goal, descriptions, representation texts, references or images.
From the identifiers, it describes an LLM agent that helps a user edit a video from their own footage:
ingest and caption clips, embed their narrations for retrieval, plan edits in a chat, execute
approved actions as function calls (overview, brainstorm, retrieve, storyboard), and edit a timeline
by hand or with language-driven trimming, then preview the result.

Following the experiment instructions, I took my own recommended defaults below without waiting for confirmation.

## Stack (empty repository → minimal stack)

- **Frontend**: Vite + React + TypeScript (one page, 3 panes).
- **Backend**: Node + Express in TypeScript (run with `tsx`), JSON-file persistence under `data/`.
- **Model calls**: every LLM step goes through `callModel()` in `server/model.ts`, which spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- **Embeddings (model_4)**: `embed()` in `server/embed.ts`, which uses `@huggingface/transformers`
  (`Xenova/all-MiniLM-L6-v2`, runs locally). The Claude CLI does not produce embeddings. If the model cannot load,
  it falls back to a deterministic hashed bag‑of‑words vector.
- **No ffmpeg on this machine** → frame sampling (tool_1 extract) and preview rendering (tool_3 execute) run in the
  browser with `<video>` + `<canvas>` (+ `MediaRecorder` for exporting the edited video to WebM).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| footage | `Footage[]` | uploaded video files (url, filename, duration) | `shared/types.ts`, `server/library.ts` |
| sampled_frames | `Frame[]` | JPEGs sampled every ~2 s (max 12/video), with timestamp | `src/lib/frames.ts`, `server/library.ts` |
| frame_captions | `string` per frame | one-sentence caption per frame | `server/processes/ingest.ts` |
| visual_narrations | `{title, summary}` per video | short title + 2–3 sentence narration of the clip | `server/processes/ingest.ts` |
| video_ids | `number` per video | sequential integer IDs (1, 2, …) | `server/processes/ingest.ts` |
| gallery | `Gallery` record | ordered video cards + optional retrieval scores + "in timeline" flags | `src/state/gallery.ts` |
| video_embeddings / video_vector_store | `{videoId, vector}[]` | narration embeddings, persisted | `server/embed.ts`, `server/processes/vectorStore.ts` |
| planning_preamble, overview_preamble, brainstorming_preamble, storyboarding_preamble, trimming_preamble | string constants | system instructions per model role | `server/prompts.ts` |
| conversation_history | `ChatMessage[]` | user / assistant / action-result messages | `src/App.tsx` state |
| editing_command, plan_revision, trimming_command | text input | chat input / trim input | `src/components/*` |
| planning_prompt etc. | string | composed prompts | `server/prompts.ts` |
| editing_goal + action_plan | `{goal, actions[]}` | goal sentence + ordered action list | `server/processes/planning.ts` |
| next_action | `string` | first pending action of the plan | `src/App.tsx` (`extractNextAction`) |
| action_approval | `"approve" \| "skip"` | buttons on the next-action card | `src/components/ChatPanel.tsx` |
| function_call | `{name, arguments}` | one of `footage_overview`, `brainstorm_ideas`, `retrieve_videos`, `storyboard` | `shared/types.ts`, `server/processes/execution.ts` |
| action_result_message | `string` | text appended to the conversation | `src/App.tsx` |
| footage_overview | text | overview of all footage | `server/processes/overview.ts` |
| video_ideas | `string[]` | brainstormed video ideas | `server/processes/brainstorm.ts` |
| retrieval_query, query_embedding, ranked_videos | string / vector / `{videoId, score}[]` | retrieval pipeline | `server/processes/retrieval.ts` |
| timeline | `Timeline` record `{clips:[{clipId, videoId, start, end}]}` versioned with a history stack | `src/state/timeline.ts` |
| selected_video_ids, removed_video_ids, selected_clip_id | selection state | gallery checkboxes / timeline checkboxes / timeline click | `src/App.tsx` |
| storyboard_response → storyboard + storyboard_video_order | `{storyboard, order[]}` | narrative + new clip order (validated permutation) | `server/processes/storyboard.ts` |
| clip_frames, clip_frame_captions | frames in the clip's video | trimming panel | `src/components/TrimPanel.tsx` |
| trimming_response → trim_bounds + trimming_rationale | `{start, end, rationale}` | validated to 0 ≤ start < end ≤ duration | `server/processes/trimming.ts` |
| undo_command, preview_command | buttons | timeline toolbar | `src/components/TimelinePanel.tsx` |
| edited_video | playback / WebM blob | sequential trimmed playback, export | `src/components/PreviewPlayer.tsx` |

## Transformations (process order)

| # | step | implementation |
| --- | --- | --- |
| P1 | tool_1 extract frames | `sampleFrames()` `src/lib/frames.ts` (browser) |
| P1 | model_1 generate captions ~ | `captionFrames()` `server/processes/ingest.ts` (vision via Read tool) |
| P1 | model_2 generate narration ~ | `narrateVideo()` `server/processes/ingest.ts` |
| P1 | tool_1 assign ids | `assignVideoId()` `server/library.ts` |
| P1 | tool_1 compose gallery | `composeGallery()` `src/state/gallery.ts` |
| P2 | model_4 translate → embeddings; tool_2 compose store | `embed()` + `addToVectorStore()` |
| P3 | human specify command; tool_1 compose; model_2 generate plan ~; human specify revision → loop | `ChatPanel`, `composePlanningPrompt()`, `generatePlan()` |
| P4 | tool_1 extract next action; human approve; model_3 translate ~; tool_1 execute; tool_1 modify history | `extractNextAction()`, `ActionCard`, `translateAction()`, `executeFunctionCall()` |
| P5 | compose + model_2 generate overview | `generateOverview()` |
| P6 | compose + model_2 generate ideas | `brainstormIdeas()` |
| P7 | extract query; model_4 embed; tool_2 match; tool_1 modify gallery | `retrieveVideos()`, `applyRanking()` |
| P8 | human select videos; add to timeline | gallery checkboxes + "Add to timeline", `addToTimeline()` |
| P9 | extract timeline narrations; compose; model_2 storyboard ~; extract; reorder | `storyboard()` server + `applyStoryboardOrder()` |
| P10 | human modify timeline | drag-and-drop reorder + manual trim slider |
| P11 | human select clip; extract frames; human trim command; compose; model_2 extract ~; extract bounds; modify | `TrimPanel`, `trimClip()` |
| P12 | human adjusts trim bounds | range sliders over the frame strip |
| P13 | human selects clips to remove | timeline checkboxes + "Remove selected" |
| P14 | undo | "Undo" button pops timeline history |
| P15 | preview → tool_3 execute | `PreviewPlayer` (sequential trimmed playback + WebM export) |

## Open choices and defaults

- Model provider: local Claude CLI (default model), with an env override per role (`MODEL_1`…`MODEL_3`).
- Persistence: footage library + vector store on disk (`data/`); conversation, plan and timeline in browser localStorage.
- Layout: left = footage gallery, centre = preview player + timeline, right = agent chat.
- The design has no images, so I chose the look myself.
