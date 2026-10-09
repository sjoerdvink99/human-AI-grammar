# Implementation notes

The design has 15 process expressions only. The name is "System X". The goal, every description, every
representation description, the references and the images are all empty. Everything below was not fixed by the design.

## Overall interpretation

- **Domain**: I read the identifiers (footage, sampled_frames, timeline, trim_bounds, storyboard, edited_video) as describing a
  video editor with an LLM agent. I treated the 15 processes as modes of one single-page app that share state.
- **Triggers** (no descriptions were given):
  - P1 runs when a file is uploaded.
  - P2 runs automatically right after P1 finishes for that video.
  - P3 runs when a chat message is sent.
  - P4 runs on each Approve click.
  - P5, P6, P7 and P9 run only when P4 executes a function call with that name.
  - P8 and P10–P15 are direct UI actions.
- **P3 loop**: it ends in `planning_prompt_1` again, so a plan revision recomposes the prompt and regenerates. The loop
  stops when the user approves actions or sends a new command. Earlier plans stay visible in the conversation.
- **P4 is one action per approval**: the next action is the first pending one. `action_approval` is categorical
  `approve | skip`. Skip marks the action skipped without calling a model. That is my reading of a categorical approval.
- **function_call vocabulary**: P5, P6, P7 and P9 all start from `function_call_1`, so I defined four functions:
  `footage_overview()`, `brainstorm_ideas(topic?)`, `retrieve_videos(query)` and `storyboard(instructions?)`.
  Trimming (P11) starts from a human selection, so it is not an agent function. The planning preamble tells the model
  that adding, removing, trimming, reordering, undo and preview are user-side steps.
- **P7 gallery_2**: every video is re-ranked by cosine similarity and the gallery is sorted by score, with a score bar on
  each card. The ranking can be cleared. There is no hard cut-off: low scores sink to the bottom.
- **P8 gallery_3**: cards of videos in the timeline get an "in timeline" flag. Adding puts each selected video in
  as a full-length clip at the end.
- **P9**: the storyboard order is validated as a permutation of the timeline's video IDs. Unknown IDs and duplicates
  are dropped, and missing IDs are appended. If a video appears twice in the timeline, both copies move together.
  The storyboard text appears in the chat as the action result.
- **P11/P12**: trim bounds are clamped to `[0, duration]` and must be at least 0.1 s apart, otherwise the call fails
  with an error. The rationale is shown in a yellow box beside the video, and the bounds are drawn over the frame strip.
- **P13/P14**: `removed_video_ids` is implemented as a selection of clips (not videos), so you can remove one of two
  copies of a video. Undo is a general version stack (up to 100 versions) covering every timeline change, not only removal.
- **P15 tool_3 execute**: ffmpeg is not installed here, so the edit is "rendered" in the browser. Trimmed clips play in
  sequence onto a canvas, and "Export WebM" records that canvas (plus audio routed through Web Audio, when possible)
  with `MediaRecorder`. Export is real-time.

## Data formats

- `shared/types.ts` defines all the types.
  - Video: `{videoId, filename, url, duration, frames[{index,time,url,caption}], narration{title,summary}, status}`.
  - Timeline: `{clips[{clipId, videoId, start, end}]}`.
  - Plan: `{goal, actions[{text,status}]}`.
  - FunctionCall: `{name, arguments{query?,topic?,instructions?}}`.
- **visual_narrations**: a title (max 8 words) plus a 2–3 sentence summary.
- **Frame sampling**: one frame every ~2 s, at most 12 per video, taken at the middle of equal segments. Frames are
  480 px wide JPEGs at quality 0.8.
- **Video IDs**: sequential integers starting at 1, never reused.
- **Persistence**:
  - The footage library and vector store are JSON files in `data/`, and media files are in `data/media`.
  - The conversation, plan and timeline history are in browser localStorage.
  - The ranking and selections are in memory.

## Models and prompts

- One `callModel()` covers model_1, model_2 and model_3. Each role can be given its own `--model` through env vars.
  Every call uses `--json-schema` for structured output, falling back to parsing JSON out of the text.
- **model_1 captioning**: frames go in batches of 6 per CLI call. The CLI gets the `Read` tool limited to the media
  directory so it can view the JPEGs.
- **model_2**: all the other generation steps. Each has a preamble (`server/prompts.ts`: narration, planning,
  overview, brainstorming, storyboarding, trimming) and is called with no tools.
- **model_3**: function-call translation, with the function name constrained to an enum and validated again in code.
- **model_4 embeddings**: Claude has no embedding endpoint, so this uses a local `all-MiniLM-L6-v2` via
  `@huggingface/transformers`. If the model cannot be downloaded, it falls back to a hashed bag of words.
  The UI header shows which backend is active.
- Overview, brainstorm and storyboard outputs are asked to be plain text, because the chat renders text, not markdown.
- Videos are ingested one at a time, so several uploads don't start many CLI processes at once.

## Layout, styling, interaction

- **Layout**: three columns. The left is the footage gallery, with cards showing a thumbnail, ID badge, duration,
  title, summary and expandable frame captions. The centre has a work area (trim panel or preview) above a
  horizontal timeline. The right is the agent chat, with a plan card, next-action Approve/Skip, a revise field and a composer.
- **Styling**: a light, neutral palette with one blue accent, system font, and hand-written CSS with no UI library.
- **Timeline**: clip width is proportional to trimmed length (minimum 110 px). Click a clip to open the trim panel,
  drag to reorder, and use the checkbox to mark it for removal.
- **Selection**: you pick videos in the gallery by clicking their thumbnail. Only videos whose processing has
  finished can be selected.
- **Loading states**: a header status shows the current model step, each card shows its processing status, and failed
  ingestion has a "retry" link. Errors appear in the header and are dismissed with a click.
- **Brainstormed ideas**: each one has a "use" link that copies it into the composer as a new command.

## Libraries

React 19 + Vite + TypeScript, Express + multer, tsx, @huggingface/transformers, vitest, concurrently.
Playwright was used only for a local end-to-end smoke test, not by the app.

## Verification

- `tsc`, the 9 vitest unit tests (validation, timeline, gallery, sampling, next-action extraction) and `vite build` all pass.
- The live server ran every model step through the Claude CLI: captioning, narration, embedding, planning, plan
  revision, translation, overview, brainstorm, retrieval, storyboard and trim.
- A headless-Chromium run on a generated WebM clip went through upload → frame sampling → ingestion → add to
  timeline → language trim → agent overview (approve) → remove → undo → preview → WebM export.
- Not driven in the browser: drag-and-drop reordering and the trim sliders, which are standard HTML controls.

## Did the design remind me of a published system?

Yes. The set of steps closely matches **LAVE** (Bryan Wang et al., "LAVE: LLM-Powered Agent Assistance and Language
Augmentation for Video Editing", IUI 2024). The steps in question are:

- captions and then "visual narrations" of footage, with video IDs and an embedding store;
- an agent that plans from an editing command and runs each action after the user approves it;
- footage overview, brainstorming, language-based retrieval and storyboarding as the agent's functions;
- LLM trimming from frame captions with a rationale;
- a gallery plus timeline editor with undo and preview.

I did not consult the paper or any code. These choices came, at least partly, from my memory of LAVE rather than
from the design:

- Narrations are a **title plus a short summary** per clip, shown on the gallery cards.
- The agent **plans, then runs actions one at a time after approval**, with the plan shown as a checklist.
  The design fixes the step order; LAVE shaped the look.
- The four function names and the idea that the **storyboard reorders the timeline and returns narrative text**
  citing video IDs.
- Trimming via **frame captions with timestamps** in the prompt, returning start/end plus a rationale shown to the user.
- The three-pane layout: gallery, timeline/preview and chat, in a broadly LAVE-like arrangement.

These choices did **not** come from LAVE: the Claude CLI as the model, the local MiniLM embeddings, browser-side
frame sampling and rendering, skip as the second approval value, the general undo stack, and the WebM export.
