# NOTES — decisions the design did not determine

design.json gives seven expressions and nothing else: no system name beyond "System X", no goal,
no descriptions for the system or its processes, no representation descriptions, no references
and no images. Everything below was my choice.

## 1. What the system is (interpretation)

| Open question | Choice | Basis |
|---|---|---|
| Domain | A voice assistant for following a how-to video while doing the task | r1 multimodal → text + audio + frames (a video); every human step is speech (`instruction audio`) and every answer is turned into audio by a tool; process 2 adds a second multimodal input (r8) judged against the video index |
| r1 | Uploaded video file | multimodal artifact demuxed into audio + frames |
| r2 (tool_1 extract, language) | Text the container already carries: embedded subtitle track, title/comment tags, or an optional uploaded .srt/.vtt | It's a deterministic tool, so it can't be speech recognition |
| r3 | 16 kHz mono wav of the soundtrack | |
| r4 | Keyframes sampled evenly: every max(4 s, duration/24), at most 24 | Simpler than scene detection, and it bounds model cost |
| r5 | One caption per keyframe | |
| r6 | Timestamped narration transcript | model_2 reads r3 (audio) |
| r7 | Video index: one segment per keyframe interval, with visual caption, narration and subtitles attached by midpoint | |
| r8 | Snapshot of the user's workspace (webcam frame or uploaded photo, with an optional note) | |
| r9 | Session record: current segment, progress log, dialogue log with answer versions; the version counter goes up on each tool_6 compose | r9_1 → r9_2 → r9_3 shared across processes 2–5 |
| r10 / r11 | Scene description / `{segmentIndex, status ∈ not_started/in_progress/completed/off_track, matches, issues[], suggestion}` | |
| r12 | Short spoken progress feedback | |
| r16 | Question type ∈ {video_content, visual_detail, my_progress, next_step, general} | Picked so the type changes what tool_6 match retrieves |
| r17 | Matched segments (keyword overlap, or the next segments for next_step), current segment, latest scene for visual/progress/next questions, progress summary | |
| r18 | The full composed prompt text (shown in the UI under "details") | |
| r23 | Refinement ∈ {shorter, more_detail, simpler, rephrase, repeat, correct} | |
| r27 | Up to 6 session-log entries ranked by keyword overlap, with recency breaking ties | |
| r32 | `{start, end, segmentIndices, reason}`, clamped to the video's duration | |
| r33 | The clip loaded in the player (start/end/reason); playback stops at the clip's end | |
| r36 | Playback action ∈ {play, pause, replay, slower, faster, normal_speed, back, forward, stop}, parsed with keyword rules | |
| Actor instances | tool_1 = demux + composer, tool_2 = keyframe sampler, tool_3 = speech-to-text, tool_4 = text-to-speech, tool_5 = video player, tool_6 = session store; model_1 = frame captioner, model_2 = ASR, model_3 = workspace judge (vision), model_4 = conversational assistant | Inferred from where each instance appears |

## 2. Process triggers and routing
- P1 starts on upload and runs in the background. The library polls a status file every 2 s and shows a progress bar.
- P2 runs when the user presses "Check my progress" (key C). An optional automatic check-in every 30/60/120 s is off by default.
- P3–P7 each start from their own push-to-talk button and key (A/R/H/F/P). The design has no routing step between processes, so I didn't add a model intent router. The user picks the mode.
- P4 always refines the most recent P3 answer. The loop repeats until the user stops asking. Every version is kept and shown (v1, v2, … with older versions dimmed).
- Each mode also accepts typed input, for testing or when no microphone is available. Typed input skips the instruction-audio step.

## 3. Models and prompts
- The provider is the Claude Code CLI, called through one function, `callModel()` in `server/model.ts`. It runs `claude -p` with `--output-format json`, `--json-schema` (zod → JSON Schema), and `--append-system-prompt` for each role. `CLAUDECODE` is removed from the environment. Output is validated with zod, and a failed call is retried once.
- Vision calls (model_1, model_3) pass image file paths and enable only the `Read` tool with `--add-dir`. Text-only calls run with `--tools ""`.
- Default models: model_1 = haiku (it captions many frames, in batches of 6 with 3 running at once); model_3 and model_4 = sonnet. Each can be overridden with an environment variable.
- **Deviation:** model_2 (speech → text from audio) and tool_3 (voice command → text) use local Whisper (`onnx-community/whisper-base.en` through `@huggingface/transformers`), not the Claude CLI, because the CLI cannot take audio input. This is the only model step that doesn't go through `callModel()`.
- Prompts are in `server/processes.ts` and `server/pipeline.ts`. Each one is built only from the representations in the state before its step. P3's generate step sees only r18. model_3 and model_4 system prompts tell the model the user may be blind or have low vision, and that output will be spoken (no markdown, short sentences).
- Validation in code: r11.segmentIndex is clamped into r7; r32 is clamped to [0, duration] with end > start; r5 gets exactly one caption per keyframe, and a missing one becomes "(no caption)" rather than being invented; r16 and r23 are enum-constrained.
- When r23 is `repeat`, the answer is returned unchanged without a model call.

## 4. Stack, data and UI
- Node 20 + TypeScript. Express backend run with tsx; React 19 + Vite frontend. Libraries: zod, multer, ffmpeg-static (no system ffmpeg was installed, and ffprobe isn't bundled, so probing parses `ffmpeg -i` output), @huggingface/transformers.
- Persistence is JSON files under `data/`: `videos/<id>/` holds the video, audio.wav, frames, artifacts.json (r2–r6), index.json (r7) and status.json; `sessions/<id>.json` holds r9; `snapshots/` holds r8. No database.
- TTS (tool_4) uses the browser's `speechSynthesis`, with a rate slider stored in localStorage. Audio artifacts (r13, r20, r24, r29) are spoken and not saved. Each answer has a 🔊 button to replay it.
- Layout:
  - Library page: upload a video plus optional subtitles, and see the list of videos with indexing progress.
  - Session page, two columns. Left: video player with the clip bar and playback-state badge (r36), the workspace camera with the check-in controls, and a collapsible video index with thumbnails (click a segment to play it). Right: the voice mode buttons, the typed fallback, and the conversation as cards (newest first) showing each intermediate representation tagged with its design id.
- Accessibility: every mode has a single-key shortcut; Esc stops speech; an `aria-live` status line announces every state change ("Listening…", "Thinking…"); focus outlines are visible.
- Visual style: warm neutral background, white cards, one blue accent, red for recording, coloured left borders per process.
- `scripts/make-sample.sh` builds a 28-second peanut-butter-sandwich test video with `say` narration and text slides. `samples/workspace.jpg` is a synthetic workspace photo.

## 5. Verification
- `npm run typecheck`: passes. `npm run build`: passes. `npm test`: 5/5 tests pass on the deterministic tools (subtitle parsing, index composition, context and history matching, playback-command parsing).
- End to end through the HTTP API with the sample video, every server-side step produced valid output: P1 (7 segments indexed), P2 (scene description, evaluation, feedback), P3 (voice audio → Whisper → question type → context → prompt → answer), P4 (refinement "shorter", 2 versions kept), P5 (history answer from 4 matched log entries), P6 (clip 20–24 s for "show me how to cut the sandwich").
- **Not verified:** I couldn't click through the browser UI in this environment. That covers microphone recording, the webcam, speech synthesis, and the P6/P7 player actions (`playClip` and `applyAction`). They compile and the Vite dev server serves them; the P7 command parser is unit-tested.

## 6. Did the design remind me of a published system?
Yes, though not one I can name with confidence. The shape (index a how-to video offline into frame captions plus transcript, then a voice-only assistant that checks the user's physical workspace against the video, answers questions, refines answers, recalls session history, and jumps to relevant clips) reminded me of HCI research on helping **blind and low-vision people follow how-to and cooking videos** with AI, e.g. work by Franklin Mingzhe Li and colleagues on BLV cooking with videos, and accessible-video systems such as AVscript. I can't say which specific paper this design encodes, and I didn't look it up.

Choices that came from that background knowledge rather than from the design:
- Framing the app around a person doing a hands-on task (cooking-style sample video) while following a video.
- Reading r8 as a **camera view of the user's workspace** and r11 as **progress against the video's steps**. The design only says "multimodal artifact" and "evaluation record".
- Prompts that assume a blind or low-vision user: non-visual descriptions, positions relative to the person, spoken-only output.
- Keyboard-first, screen-reader-friendly controls (single-key push-to-talk, `aria-live` announcements, adjustable speech rate).
- The question-type categories (visual_detail, my_progress, next_step) and refinement types (shorter, simpler, repeat), which mirror needs commonly reported in that literature.
