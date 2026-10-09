# NOTES — decisions the design did not determine

The design contained only 15 expressions. It had no name beyond "System X", and no goal, description, process names, representation descriptions, references, or images. Every identifier (`r1`…`r50`) is opaque. Everything below is therefore my choice.

## Interpretation of the identifiers
- **Domain.** I read the system as an LLM-agent-assisted **video editor**. `r1` (artifact visual*) is the set of uploaded videos. `r2` is keyframes, `r3` is frame captions, and `r4` is a per-video title and summary. `r5` is numeric video ids and `r6` is the footage gallery. `r7`/`r8` are embeddings and a vector index. `r29` is the timeline, and `r50` is the rendered output video. The visual medium could also have meant still images. I chose video because of the trim steps (P11/P12), the "render" step (`tool_3 execute` → visual), and the timeline-like record that clips are added to, reordered, and deleted from.
- **P3.** `r9` is the agent system prompt and `r10` is the conversation history. `r11` is the user message, and `r12` is the composed prompt. `r13` is the assistant reply and `r14` is an ordered action plan. `r15` is the user's feedback on the plan, and composing it back into `r12` is the plan-revision loop.
- **P4.** `r16` is the next pending plan action. `r17` (categorical) is the user's Run/Skip decision. `r18` is a function call `{fn, args}`, `r19` is the function's result text, and `modify` appends it to `r10`. The step ending in the start state is the loop to the next action.
- **Which processes `r18` drives.** P5, P6, P7, and P9 all take `r18` as input, so they are the four agent functions:
  - P5 is a footage overview (single text).
  - P6 is a brainstorm (list of ideas).
  - P7 is a semantic search that re-sorts the gallery (`r6_2`).
  - P9 is a storyboard that reorders the timeline and writes a narrative (`r36`).
- **P11.** I read this as natural-language trimming of one selected clip. `r39` is the clip, `r40`/`r41` are its keyframes and captions, and `r42` is the user's request. `r44` is `{start, end, reasoning}`, `r45` is the trim range, and `r46` (evaluation) is the model's reasoning, shown beside the trim. P12 is manual adjustment of that range.
- **P13/P14.** P13 deletes the selected clips. P14 (`r29_7` + `r29_2` → categorical → `r29_8`) is a Keep/Undo decision after deletion. P14 depends on both versions of the timeline, so the earlier one is kept.
- **P15.** `r49` (categorical) is the export resolution (480p/720p/1080p), and `r50` is an mp4.
- **P8.** `r30` is the gallery checkbox selection. Adding videos updates both the timeline (`r29_2`) and the gallery's "on timeline" flags (`r6_3`).
- **P10.** The human modification of the timeline is drag-to-reorder.

## Triggers (the design describes none)
- P1 and P2 run automatically for each uploaded video, sequentially in the background. If a step fails, the video is marked failed and has a Retry button.
- P3 runs on "Send". "Revise plan" sends the text as plan feedback (`r15`). Both buttons exist because the design has two distinct human inputs.
- P4 runs one action per Run/Skip click, so the user approves each action.
- P11 runs on "Trim with AI" and P12 on "Apply trim". P13 runs on "Delete" and P14 on "Keep"/"Undo". P15 runs on "Export video".

## Model steps and prompts
- **Provider.** All generative steps use `callModel()`, which runs `claude -p --output-format json --model $MODEL` with `CLAUDECODE` removed. It passes `--tools ""`, except for captioning.
- **Structured output.** Every structured output is validated JSON, and an invalid answer is retried once (`callModelJSON`).
- **model_1 (captioning).** One CLI call per video with all of its keyframe paths. Only the `Read` tool is allowed, plus `--add-dir` for the frames directory, so Claude can view the images. The output is `{"captions": [...]}` with an exact count check.
- **model_2.** One configuration is shared by summarize, agent reply/plan, overview, brainstorm, storyboard, and trim, because the design uses the same actor `model_2` for all of them. Each operation has its own prompt (see `server/prompts.ts` and the inline templates).
- **model_3.** This is a separate prompt and can use a separate model (`MODEL_TRANSLATE`). It translates a plan action into one of four functions, and the server validates the result against a typed union.
- **model_4.** This is a non-generative embedding model: the local `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, with 384 dimensions and mean pooling. It embeds the text "title. summary".
- **Agent context.** The agent prompt (`r12`) contains only the system prompt, the last 30 chat messages, and the user turn (plus the current plan in feedback mode). Per the design, it does *not* contain the footage descriptions. It learns about the footage only through function results in the history.
- **Output limits.** The plan is capped at 6 actions and the brainstorm at 5 ideas.
- **Storyboard validation.** The returned order must be a permutation of the current clip indices. The update is rejected if the timeline changed while the model was running.
- **Trim validation.** Start and end are clamped to the video's duration, and the segment must be at least 0.2 s long.

## Data formats and persistence
- **Persistence.** One JSON file (`data/state.json`) holds all state. Media files live in `data/videos`, `data/frames`, and `data/exports`. There is no database.
- **Keyframes.** Up to 8 per video, evenly spaced (about one per 1.5 s for short videos), scaled to 480 px wide JPEG.
- **Timeline clip.** `{clipId, videoId, start, end, trimReason?}`. A newly added clip spans the whole video. Every timeline change pushes the previous version to `timelineHistory` (capped at 50).
- **Search results** (`r28`). Every indexed video is ranked by cosine score. The gallery is re-sorted, and each card shows a score badge with a bar.
- **User messages in the history.** The user's messages and the assistant's replies are also appended to the chat history (`r10`), so it reads as a conversation. The design only shows `r10` being modified in P4.
- **Stale trim reasoning.** After a manual trim (P12), the previous AI reasoning (`r46`) stays visible. The design carries `r46` alongside `r45_2`.

## Layout, styling, interaction
- **Layout.** Three columns: footage gallery on the left; timeline and trim panel in the center; assistant chat on the right. The header holds Upload, export resolution, Export, and the latest-export link.
- **Gallery cards.** Each card shows the first keyframe, an id badge, title, summary, duration, and a checkbox. Clicking the thumbnail expands a video player and every keyframe with its caption.
- **Timeline.** A horizontal strip whose clip widths are proportional to their trimmed duration. You drag to reorder, click to select, and tick a box to mark a clip for deletion. The storyboard narrative is shown above the strip.
- **Trim panel.** A video preview that loops only the selected range, a natural-language trim field, the AI reasoning in a green box, start/end sliders, and a keyframe strip in which frames outside the range are dimmed.
- **Chat.** The plan is shown as a dashed box with per-step status (pending/done/skipped/error) and Run/Skip on the next step. Brainstorm results render as numbered lists, and function results are labelled with the function name.
- **Polling and busy states.** The UI polls `/api/state` every 1.5 s. Busy flags drive loading states ("Thinking…", "running…", "Trimming…", "Rendering…").
- **Styling.** Plain CSS, system font, neutral grey with a blue accent.

## Libraries
- **Stack.** Express, Multer, React 19 + Vite, TypeScript (with `tsx`), `ffmpeg-static`, `@huggingface/transformers`, and `concurrently`.
- **Video probing.** `ffprobe-static` shipped an x86-only binary that cannot run on this arm64 machine. Duration and audio presence are therefore parsed from `ffmpeg -i` output instead.
- **Rendering.** An ffmpeg `filter_complex`: trim each clip, scale and pad to 16:9 at the chosen height, 30 fps, then concat. Audio is kept only if every clip has an audio track.

## Verification performed
- `npm run typecheck`, `npm test` (2 unit tests), and `npm run build` all pass.
- I walked every process through the HTTP API with three synthetic videos in `samples/`. All of these ran successfully:
  - upload → keyframes, captions, summaries, and index (P1, P2)
  - chat and plan revision (P3), with skip and run (P4)
  - search (P7), storyboard (P9), overview (P5), brainstorm (P6)
  - add to timeline (P8), reorder (P10), AI trim (P11), manual trim (P12)
  - delete with undo and with keep (P13, P14)
  - export at 480p (P15), which produced a 9.0 s H.264/AAC mp4
- I could **not** check the browser UI visually, because no browser is available on this machine. I confirmed only that the built page and the media files are served.

## Did the design remind me of a published system?
Yes. Once I had read the structure as video editing, it strongly resembled **LAVE: LLM-Powered Agent Assistance and Language Augmentation for Video Editing** (Wang et al., IUI 2024). In LAVE:
- a VLM captions sampled frames
- an LLM writes titles and summaries for each video
- the summaries are embedded for semantic search
- an LLM agent plans actions and executes them after the user approves
- the agent's functions are footage overview, brainstorming, semantic retrieval, and storyboarding
- an LLM trims a clip from frame captions and a user instruction, and explains its choice

What came from that knowledge rather than from the design:
- **The domain itself.** Video editing, as opposed to, say, an image collage or slide tool. The structure alone does support it.
- **Names and number of the agent functions.** "footage overview", "brainstorm", "search", and "storyboard" for P5/P6/P7/P9. The design only shows that these four processes consume a function call.
- **Plan-then-execute with per-action approval.** Reading `r14` as an action plan and `r17` as an approve/skip decision.
- **Per-video titles and summaries.** Reading `r4` as title + summary generated from frame captions, and embedding that text for search.
- **Trim explanation.** Reading `r46` as the model's explanation of its trim choice, and having the trim prompt use timestamped frame captions.
- **Storyboard output.** Having the storyboard produce a narrative text plus a new clip order.
- **UI layout.** A gallery, a timeline, and an agent chat panel side by side.

These choices did *not* come from LAVE:
- the Keep/Undo reading of P14
- the export resolution as `r49`
- the local MiniLM embedding model
- the CLI-based provider
- all prompt wording
- the visual styling

I did not consult LAVE or any other source during this run. The points above are from memory.
