# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Only the
15 expressions remain, with opaque identifiers (`r1` … `r50`). I inferred the meaning of each
identifier from its role, its medium, and where it sits in the process structure. The structure (visual
items → extracted visuals → captions → per-item text → ids → gallery; a vector index; a chat agent
with a plan that is executed one step at a time as function calls; a record that
clips are added to, reordered, trimmed, deleted from, and rendered) reads most naturally as an
**LLM-agent-assisted video editor**. This plan uses that reading. (Without the user's input, I am
confirming it myself, as the experiment instructions say.)

## Stack (empty repo → minimal stack)

- Backend: Node 20 + Express + TypeScript (run with `tsx`), persistence as JSON in `data/state.json`,
  media files under `data/`.
- Frontend: React + Vite + TypeScript, single page.
- Model steps: the `claude` CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the env),
  wrapped in one function: `callModel()` in `server/model.ts`.
- `model_4 translate` (not generative → embeddings): local sentence-embedding model
  `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, wrapped in `embed()` in `server/embed.ts`.
- `tool_1` = server-side deterministic code; `tool_2` = vector index (`server/vectorIndex.ts`);
  `tool_3` = ffmpeg renderer (`ffmpeg-static`, `server/media.ts`).

## Representations

| id | type | inferred contents | file |
|---|---|---|---|
| r1 | artifact visual* | uploaded source videos | `data/videos/*`, `Video.file` in `server/types.ts` |
| r2 | artifact visual* | keyframes sampled from each video (with timestamps) | `Video.frames` |
| r3 | artifact language* | one caption per keyframe | `Frame.caption` |
| r4 | artifact language* | per-video title + summary | `Video.title`, `Video.summary` |
| r5 | artifact numeric* | numeric video ids | `Video.id` |
| r6 | artifact record | footage gallery: ordered video ids, search query/scores, "in timeline" flags | `State.gallery` |
| r7 | artifact numeric* | summary embeddings | `IndexEntry.vector` |
| r8 | artifact record | vector index {id → vector} | `State.index` |
| r9 | instruction language | agent system prompt | `prompts.ts: AGENT_SYSTEM` |
| r10 | artifact language | chat history (incl. tool results) | `State.chat` |
| r11 | instruction language | user's chat message | chat input |
| r12 | instruction language | composed agent prompt | `composeAgentPrompt()` |
| r13 | instruction language | agent reply to user | `ChatMessage.content` (assistant) |
| r14 | instruction language | proposed action plan (ordered list of actions) | `State.plan` |
| r15 | instruction language | user feedback on the plan | chat input (revision mode) |
| r16 | instruction language | next pending action extracted from plan | `nextAction()` |
| r17 | instruction categorical | user decision on that action: run / skip | buttons |
| r18 | instruction record | function call {fn, args} | `FunctionCall` |
| r19 | artifact language | function execution result text | appended to chat |
| r20 | instruction language | footage-overview prompt | `prompts.ts: OVERVIEW` |
| r22 | artifact language | footage overview | chat result |
| r23 | instruction language | brainstorm prompt | `prompts.ts: BRAINSTORM` |
| r25 | artifact language* | brainstormed ideas | chat result |
| r26 | instruction language | search query | `FunctionCall.args.query` |
| r27 | artifact numeric | query embedding | `searchFootage()` |
| r28 | artifact record* | matches {id, score} | `gallery.results` |
| r29 | artifact record | timeline {clips:[{clipId, videoId, start, end}], narrative} with version history | `State.timeline`, `State.timelineHistory` |
| r30 | selection numeric* | video ids selected in gallery | gallery checkboxes |
| r31 | instruction language | storyboard prompt (+ optional user direction from args) | `prompts.ts: STORYBOARD` |
| r32/r33 | language*/numeric* | summaries/ids of the clips on the timeline | `storyboard()` |
| r34 | instruction language | composed storyboard prompt | `storyboard()` |
| r35 | artifact record | model output {narrative, order[]} | validated JSON |
| r36 | artifact language | narrative | `timeline.narrative` |
| r37 | artifact numeric* | new clip order | `timeline.clips` reorder |
| r38 | instruction language | trim system prompt | `prompts.ts: TRIM` |
| r39 | selection numeric | selected timeline clip | UI state `selectedClip` |
| r40/r41 | visual*/language* | that clip's keyframes and captions | trim panel |
| r42 | instruction language | user's trim instruction | trim panel input |
| r43 | instruction language | composed trim prompt | `trimClip()` |
| r44 | artifact record | model output {start, end, reasoning} | validated JSON |
| r45 | selection numeric | trim range [start, end] | clip.start/end, range slider |
| r46 | evaluation language | model's reasoning for the trim | shown beside the trim |
| r47 | selection numeric* | timeline clips selected for removal | timeline checkboxes |
| r48 | instruction categorical | keep / undo after deletion | buttons |
| r49 | instruction categorical | export resolution 480p/720p/1080p | select |
| r50 | artifact visual | rendered mp4 | `data/exports/*` |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| P1 | tool_1 extract | `extractFrames()` (ffmpeg) | server/media.ts |
| P1 | model_1 generate~ | `captionFrames()` (vision via CLI Read tool) | server/processes.ts |
| P1 | model_2 generate~ | `summarizeVideo()` | server/processes.ts |
| P1 | tool_1 assign | `assignId()` | server/processes.ts |
| P1 | tool_1 compose | `composeGallery()` | server/processes.ts |
| P2 | model_4 translate | `embed()` | server/embed.ts |
| P2 | tool_2 compose | `VectorIndex.upsert()` | server/vectorIndex.ts |
| P3 | human specify | ChatPanel input | web/ChatPanel.tsx |
| P3 | tool_1 compose | `composeAgentPrompt()` | server/agent.ts |
| P3 | model_2 generate~ | `agentRespond()` → {reply, plan} | server/agent.ts |
| P3 | human specify / compose (loop) | "Revise plan" feedback → same endpoint | web/ChatPanel.tsx |
| P4 | tool_1 extract | `nextAction()` | server/agent.ts |
| P4 | human specify | Run / Skip buttons | web/ChatPanel.tsx |
| P4 | model_3 translate~ | `actionToCall()` → FunctionCall | server/agent.ts |
| P4 | tool_1 execute | `executeCall()` dispatch | server/agent.ts |
| P4 | tool_1 modify (loop) | append result to chat, advance plan | server/agent.ts |
| P5 | compose + model_2 generate~ | `footageOverview()` | server/functions.ts |
| P6 | compose + model_2 generate~ | `brainstorm()` | server/functions.ts |
| P7 | extract, model_4 translate, tool_2 match, modify | `searchFootage()` | server/functions.ts |
| P8 | human select + modify | gallery checkboxes → "Add to timeline" | web/Gallery.tsx, server `addToTimeline()` |
| P9 | extract, compose, model_2 generate~, extract, modify | `storyboard()` | server/functions.ts |
| P10 | human modify | drag-reorder / move buttons on timeline | web/Timeline.tsx |
| P11 | human select, extract, human specify, compose, model_2 extract~, extract, modify | trim panel → `trimClip()` | web/TrimPanel.tsx, server/functions.ts |
| P12 | human select + modify | range inputs on trim panel | web/TrimPanel.tsx |
| P13 | human select + modify | timeline checkboxes → "Delete" | web/Timeline.tsx |
| P14 | human specify (categorical) + modify | Keep / Undo bar after deletion | web/Timeline.tsx |
| P15 | human specify + tool_3 execute | Export resolution + render | web/ExportBar, server/media.ts `render()` |

## Open choices (defaults taken)

- Provider: Claude Code CLI; model via env `MODEL` (default `sonnet`).
- Persistence: single JSON file + media folder; no database.
- Layout: three columns — gallery (left), preview/timeline/trim (center), agent chat (right).
- Frames per video: up to 8, evenly spaced.
- Processing is triggered on upload; the client polls state every 1.5 s while jobs run.
