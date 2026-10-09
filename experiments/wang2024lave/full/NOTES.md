# NOTES: decisions the design did not determine

`design.json` fixes the processes, actors, and representation types. It has no representation descriptions, references, or images. Everything below was my choice.

## Stack and infrastructure
- **Stack**: Node 20 + Express 5 + TypeScript (run with `tsx`). React 18 + Vite frontend with plain CSS and no UI library. Tests use Vitest, with happy-dom for one UI smoke test.
- **Model provider**: `server/llm.ts` `callModel()` spawns `claude -p --output-format json --model <m> --system-prompt … --no-session-persistence [--json-schema …]` with `CLAUDECODE` removed from the environment. The prompt goes to stdin. Structured outputs use `--json-schema` and read `structured_output`, with a fallback that parses JSON out of `result`. `MODEL_PROVIDER` selects the provider.
- **Model roles** (model_1–3 need distinct configurations):
  - model_1 (vision-language) = `sonnet`, given only the `Read` tool and `--add-dir` limited to that video's frame folder. It reads the JPEG frames itself.
  - model_2 (LLM) = `sonnet`, with no tools.
  - model_3 ("fine-tuned for function calling") = `haiku`, with no tools. A strict JSON schema with an `enum` of the four function names stands in for the fine-tuned function-calling checkpoint. The output is also validated in code (`validateFunctionCall`).
- **model_4 (embedding)**: the Claude CLI has no embedding endpoint, and no API key was available. `embed()` is therefore a local, deterministic **1536-dimensional hashed embedding**: signed feature hashing of word unigrams, bigrams and character trigrams, with stop-word removal, crude stemming and L2 normalisation. It matches the design's dimension and the "same model for index and query" requirement. It is not a learned model, so retrieval is lexical rather than semantic. This is the one model step **not** served by the Claude CLI. Swap it via `EMBED_PROVIDER` in `server/llm.ts`.
- **tool_1 / tool_3 (video)**: ffmpeg from the `ffmpeg-static` npm package, because the system has no ffmpeg. `ffprobe-static` ships only an x86 binary on arm64, so duration and audio detection come from parsing `ffmpeg -i` stderr.
- **tool_2 (vector store)**: a small in-process cosine-similarity store persisted to `data/vectors.json`.
- **Persistence**: single user, single project, everything under `data/`: `db.json` (videos, captions, narrations, gallery order), `timeline.json` (all timeline versions, for undo), `conversation.json` (agent chat), plus footage, frames and rendered output.

## Data formats
- Video IDs are incrementing integers assigned on upload.
- Frames: one JPEG per second, 384 px wide. Frame *i* (0-based) = second *i*, and it is also the "frame ID" used for trimming.
- Clip = `{videoId, startFrame, endFrame}` with inclusive frame bounds. A video can appear on the timeline at most once, so the clip ID equals the video ID. The design orders the timeline by video IDs and visually distinguishes videos "already included", which suggests this.
- Synthesis segment = `[startFrame, min(endFrame+1, duration))` seconds. Each segment is scaled and padded to 1280×720 at 30 fps. Silent clips get generated silent audio. Output is H.264/AAC MP4, cached by a hash of the clip list.
- Plan = `{goal, actions:[{action, context}], reply}`. I added `reply` so that non-editing questions get an answer with an empty plan. At most 6 actions.
- Function call = `{name: overview|brainstorm|retrieve|storyboard, arguments:{query?, guidance?}}`.
- Brainstorm ideas = `{title, description, videoIds, rationale}[]`, with unknown video IDs filtered out.
- Storyboard response = `{narrative, scenes:[{videoId, description}], order:number[]}`. Validation keeps only timeline IDs, drops duplicates, and **appends any timeline video the model omitted** rather than deleting it.
- Trimming response = `{startFrame, endFrame, rationale}`. Bounds are clamped to the clip and swapped if reversed.

## Process and interaction details
- **Trigger for process 1**: preprocessing starts automatically on upload. It runs as a serial queue, one video at a time, with up to 3 captioning calls of 12 frames each in parallel. Interrupted jobs re-queue on restart. Failed videos show a Retry link. Frames that end up without a caption copy the previous caption.
- **Gallery**: a card grid with a mid-video thumbnail, ID badge, duration, and title. The summary appears as an overlay on hover. Cards have checkboxes, there is "Select all", and the "Add N to timeline" button adds the selected videos. Cards for videos already on the timeline are dimmed and show an "In timeline" badge. Videos can be deleted (×), which the design does not mention; it is only housekeeping.
- **Retrieval-ranked gallery**: a banner shows the query and each card shows its rank and similarity. "Show original order" restores gallery_1. The design allows browsing "the original or retrieval-ranked gallery" but gives no control for switching between them, so I added this button.
- **Planning loop (process 3)**: a plan card shows the goal and numbered actions with Accept plan / Revise… / Abandon. A revision recomposes the prompt from the previous goal and plan, the revision text, and the history. The planning prompt includes the last 10 conversation entries and a one-line editor state (gallery size, timeline IDs).
- **Execution loop (process 4)**: after acceptance, a "Next action" card shows one action at a time with Approve / Revise… / Cancel plan. Each approval runs model_3 and then the function. The result is appended to the chat, and the next action is extracted. A failed action is marked ✕ and the plan continues to the next action. The function call made is shown under each action.
- The agent runs asynchronously on the server. The UI polls `/api/state` every 1.5 s and shows a spinner with the current step. Only one agent operation runs at a time.
- **Results in chat**: the overview is rendered as Markdown with a minimal renderer. Ideas are cards with video chips. Retrieval shows a ranked list. The storyboard shows the narrative and one scene per clip.
- **Timeline**: a horizontal strip at the bottom. Clip width is proportional to the trimmed duration (8 px/s, clamped to 110–320 px). Each clip shows start, middle and end thumbnails, its position, title, and duration, with ✂ when trimmed. Interactions:
  - HTML5 drag and drop, with an insertion marker
  - click to select, and Cmd/Ctrl/Shift-click for multi-select
  - Delete/Backspace or the Delete button to remove
  - Clear all
  - Undo button and Cmd/Ctrl+Z, with a 100-version history covering all timeline edits, including storyboard reorders and trims
- **Trimming window (processes 11 and 12)**: opens on double-clicking a clip. It contains:
  - a player constrained to the kept segment
  - a language command box with a Trim button, and a rationale panel
  - a grid of all 1-fps frames with frame ID and timestamp, a caption on hover, and excluded frames dimmed and greyed
  - manual trim: click the first frame to keep and then the last one, with a live preview of the range while hovering
  - a Reset button for the full clip
- **Preview (process 15)**: the "▶ Play" button renders server-side and opens a modal player with a Download link.
- **Layout and styling**: a dark editor theme. Gallery on the left, assistant chat on the right (420 px), timeline across the bottom (210 px), and trimming and preview in modals. Errors appear as a toast.

## Prompts
All are in `server/prompts.ts`:
- frame captioning (one sentence of at most 25 words per frame, factual)
- narration (a 3–8 word title and a 2–4 sentence summary, from the timestamped captions only)
- planning preamble (it describes the four functions and tells the model not to plan manual steps)
- function-calling system prompt
- overview preamble (themes, with titles and "[id]")
- brainstorming preamble (3 concepts, with footage IDs and why)
- storyboarding preamble (use every timeline ID exactly once, follow the guidance or devise a narrative)
- trimming preamble (inclusive frame IDs plus a rationale)

## Verification performed
- `npm run typecheck`, `npm run build`, and `npm test` pass. The tests cover the tools and validators, plus a UI render smoke test against a captured live state.
- An end-to-end run against the real Claude CLI used three synthetic clips generated with PIL and ffmpeg. Upload, captioning, narration and indexing worked. So did: plan → accept → approve retrieve("dog") → gallery re-ranked; storyboard → timeline reordered; overview; plan revision → brainstorm; language trim ("keep only the part with the dog" → frames 4–7 with a rationale); remove → undo; and preview rendering. The UI was not exercised in a real browser because no browser was available. The DOM smoke test renders every view from real state.

## Did the design remind me of a published system?
Yes. The design matches **LAVE** (Wang et al., "LAVE: LLM-Powered Agent Assistance and Language Augmentation for Video Editing", IUI 2024) very closely:
- language-augmented footage with VLM frame captions and LLM titles and summaries
- a plan-and-execute agent with per-action approval
- four functions: overview, brainstorm, retrieval, storyboarding
- 1536-dim embeddings (OpenAI ada-002 size) in a vector store
- LLM trimming of a single clip from timestamped 1-fps frame captions
- a drag-and-drop timeline

I did not look anything up. Choices that came partly from my memory of that paper rather than from the design:
- Calling the summaries **"visual narrations"** in the UI copy and treating the gallery as cards with title, duration, and a hover summary. The design states the hover summary itself; the card styling was my choice.
- **Per-action approval cards** that show "next action" with approve/revise/cancel buttons. The design implies this; I recalled the paper's sequential-approval UI.
- Showing **frames with timestamps in a trimming window** and letting users click start and end frames. The design states this too; my memory only reinforced the grid layout.
- The 4-function vocabulary in the planning preamble, and the instruction that the planner should not plan manual steps.
- The overall three-region layout (gallery, chat, timeline at the bottom). The design does not give a layout, and I placed things roughly as I remember LAVE's interface.

I did not reproduce LAVE's actual prompts, models (it used GPT-4/LLaVA/ada-002), or visuals. Those were all written or chosen independently here.
