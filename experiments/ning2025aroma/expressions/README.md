# System X — a voice-first cooking assistant grounded in a recipe video

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 7 processes). A recipe video is analysed into
time-aligned **recipe knowledge**; while you cook, a camera is compared against the recipe and you
talk to the assistant hands-free (questions, follow-ups, "what did I do?", "show me that part",
playback commands). Everything that happens is kept in a **session memory**.

## Run

Requirements: Node 20+, the `claude` CLI logged in, a Chromium-based browser (audio decoding of
the video and microphone use happen in the browser). The first transcription downloads the
Whisper model (~75 MB) into `data/models/`.

```bash
npm install
npm run build && npm start        # http://localhost:3001
# or, for development with hot reload:
npm run dev                       # http://localhost:5173 (API on :3001)
```

Checks: `npm run typecheck`, `npm test` (deterministic tools), and an end-to-end browser walkthrough
of all seven processes with a synthesised recipe video: `node scripts/e2e.mjs` (macOS: uses `say`
and Playwright's cached Chromium; set `CHROMIUM=/path/to/chrome` otherwise).

Environment: `MODEL_1..MODEL_4` (Claude model alias per role, default `sonnet`), `MODEL_CONCURRENCY`
(default 4), `ASR_MODEL` (default `Xenova/whisper-base.en`), `PORT`, `DATA_DIR`,
`LLM_PROVIDER` (only `claude-cli` is implemented; every model call goes through
`server/llm.ts → callModel()`).

## Using it

1. **Prepare a recipe** — choose a video file and press *Analyse video*. Watch transcript, keyframes
   with their descriptions, and sound descriptions appear; when done, the cooking view opens.
2. **Camera** — *Use webcam* (or *Use video file as camera* for testing), then *Start watching*
   (continuous) or *Observe once*. Alerts are spoken and shown in the conversation.
3. **Talk** — press a mode button or its number key, speak, press again (or Space) to finish:
   `1` Ask · `2` Follow up (revises the last answer) · `3` My session · `4` Show me (plays a clip of
   the recipe video) · `5` Playback (pause, play, replay, slower, faster, back/forward N seconds,
   mute). Each mode can also be typed.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 extract]` video_recipe → recipe_audio + transcript | `web/src/media/audio.ts decodeTo16kMono` (browser) → `server/asr.ts transcribeRecipe` via `server/processes/ingest.ts extractTranscript` |
| 1 | `[tool_2 extract]` → keyframes* | `web/src/media/keyframes.ts extractKeyframes` (frame differencing) → `POST /api/recipes/:id/keyframes` |
| 1 | `[model_1 extract]~` → visual_descriptions* | `server/processes/ingest.ts describeKeyframes` |
| 1 | `[model_2 extract]~` → sound_descriptions* | `server/audioFeatures.ts computeAudioFeatures` + `ingest.ts describeSounds` |
| 1 | `[tool_1 compose]` → recipe_knowledge | `server/retrieve.ts composeRecipeKnowledge` |
| 2 | camera_stream sampling | `web/src/components/CameraPanel.tsx` (loop) |
| 2 | `[model_3 extract]~` → scene_observation | `server/processes/monitor.ts observeScene` |
| 2 | `[model_3 evaluate]` → alignment | `monitor.ts evaluateAlignment` |
| 2 | `[tool_6 compose]` → session_memory_2 | `server/store.ts composeMemory` (in `runMonitorCycle`) |
| 2 | `[model_4 generate]~` → alert | `monitor.ts generateAlert` (only when `alignment.needs_alert`) |
| 2 | `[tool_4 translate]` → alert_audio | `web/src/speech.ts speak` |
| 3–7 | `[human specify]` (audio) | `web/src/components/VoiceBar.tsx` + `web/src/media/recorder.ts` |
| 3–7 | `[tool_3 translate]` audio → text | `web/src/media/audio.ts` → `POST /api/transcribe` → `server/asr.ts transcribeUtterance` |
| 3 | `[model_4 assign]` → event | `server/processes/converse.ts classifyQuery` |
| 3 | `[tool_6 match]` → retrieved_context | `server/retrieve.ts matchContext` |
| 3 | `[tool_1 compose]` → grounded_prompt | `retrieve.ts composeGroundedPrompt` |
| 3 | `[model_4 generate]~` → answer | `converse.ts answerQuestion` |
| 3 | `[tool_4 translate]` → spoken_answer; `[tool_6 compose]` → session_memory_3 | `speech.ts speak`; `store.ts composeMemory` in `converse.ts ask` |
| 4 | `[model_4 assign]` → followup_event | `converse.ts classifyFollowup` |
| 4 | `[model_4 modify]~` answer_1 → answer_2 | `converse.ts modifyAnswer`; versions kept in `App.tsx` (`versions`) |
| 4 | `[tool_4 translate]`, `[tool_6 compose]` → loop | `speak`; `composeMemory` in `converse.ts followup` |
| 5 | `[tool_6 match]` → memory_evidence | `retrieve.ts matchMemory` |
| 5 | `[model_4 generate]~` → memory_answer; `[tool_4 translate]` | `converse.ts answerFromMemory`; `speak` |
| 6 | `[model_4 match]` → clip_selection | `converse.ts matchClip` |
| 6 | `[tool_5 execute]` → clip | `web/src/components/ClipPlayer.tsx` (plays the selected range) |
| 7 | `[tool_5 execute]` → playback_state | `shared/playback.ts parsePlaybackInstruction / executePlayback` on `ClipPlayer` |

Representations are typed in `shared/types.ts`, named after the design's identifiers. System
prompts per model role are in `server/prompts.ts`; the task prompt and JSON schema for each
operation sit next to the function that calls it. See `PLAN.md` and `NOTES.md` for decisions.
