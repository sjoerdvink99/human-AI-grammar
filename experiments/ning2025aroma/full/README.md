# System X — non-visual cooking assistant

![Screenshot of the rebuilt app](screenshot.webp)

This is a web application built from the Human-AI grammar design in [`design.json`](design.json).
It helps blind and low-vision cooks in two ways:

1. **Prepare.** A recipe video is preprocessed offline into structured recipe knowledge.
2. **Cook.** At cooking time, the app:
   - monitors the camera and gives proactive spoken corrections;
   - answers spoken questions and handles follow-ups;
   - recalls earlier activity in the session;
   - plays clips from the recipe video and takes voice commands to control them.

See [PLAN.md](PLAN.md) for the implementation plan and [NOTES.md](NOTES.md) for every decision the design left open.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, and Chrome or Edge (for the Web Speech API).

```bash
npm install
npm start            # http://localhost:3000
npm test             # deterministic tools (tool_1, tool_5, tool_6)
npm run check        # syntax check of all modules
```

Environment variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| `MODEL_1`, `MODEL_2` | Claude model alias for the offline models | `sonnet` |
| `MODEL_3`, `MODEL_4` | Claude model alias for the live models | `haiku` |
| `MODEL_TIMEOUT_MS` | Overrides the per-call timeout | 180 s offline, 60 s live |
| `PORT` | HTTP port | `3000` |
| `DATA_DIR` | Where data is stored | `./data` |

Every model step goes through `callModel()` in `server/llm.js`. That function runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment, and it is the only place to change to swap providers.

### Using it

1. Open **Prepare a recipe video**. Give a title, a video, and ideally a `.vtt`/`.srt` captions file, then click **Extract recipe knowledge**. Without captions, Whisper runs in the browser; its model is downloaded from a CDN on first use.
2. Open **Cook**, pick the recipe, and start a session. Allow the camera and microphone.
3. Keys:

| Key | Action |
| --- | --- |
| Space | Ask a question, or follow up while an answer is open |
| D | Done with the answer |
| R | What did I do earlier? |
| V | Find a part of the video |
| P | Video command: play, pause, stop, again, back, slower, faster |
| M | Turn monitoring on or off |
| Esc | Stop speaking |

Every voice action also has a typed fallback.

## Design → code map

| Process | Transformation | Implemented in |
| --- | --- | --- |
| 1 Extract video-recipe knowledge | `[tool_1 extract]` video → transcript + recipe_audio | `public/js/prepare.js` (`tool1_extractAudio`, `tool1_transcribe`), `server/tools.js` (`parseCaptions`, `tool1_segmentTranscript`), `POST /api/recipes/:id/transcript` |
| | `[tool_2 extract]` → keyframes* | `public/js/prepare.js#tool2_extractKeyframes`, `POST /api/recipes/:id/keyframes` |
| | `[model_1 extract]~` → visual_descriptions* | `server/models.js#model1_extractVisual`, `POST /api/recipes/:id/visual` |
| | `[model_2 extract]~` → sound_descriptions* | `public/js/prepare.js#soundSegments` (spectrogram + features), `server/models.js#model2_extractSound`, `POST /api/recipes/:id/sound` |
| | `[tool_1 compose]` → recipe_knowledge | `server/tools.js#tool1_composeRecipe`, `POST /api/recipes/:id/compose` |
| 2 Monitor cooking | camera_stream, every ~2 s | `public/js/cook.js#monitorLoop` |
| | `[model_3 extract]~` → scene_observation | `server/models.js#model3_extractScene` |
| | `[model_3 evaluate]` → alignment | `server/models.js#model3_evaluateAlignment` |
| | `[tool_6 compose]` → session_memory_2 | `server/tools.js#tool6_composeObservation` |
| | `[model_4 generate]~` → alert | `server/models.js#model4_generateAlert` (`POST /api/sessions/:id/observe`) |
| | `[tool_4 translate]` → alert_audio | `public/js/speech.js#tool4_speak` |
| 3 Answer questions | `[human specify]` utterance, `[tool_3 translate]` → query | `public/js/cook.js#voice`, `public/js/speech.js#tool3_listen` |
| | `[model_4 assign]` → event | `server/models.js#model4_assignEvent` |
| | `[tool_6 match]` → retrieved_context | `server/tools.js#tool6_match` |
| | `[tool_1 compose]` → grounded_prompt | `server/tools.js#tool1_composeGroundedPrompt` |
| | `[model_4 generate]~` → answer | `server/models.js#model4_generateAnswer` |
| | `[tool_4 translate]`, `[tool_6 compose]` | `tool4_speak`, `tool6_composeConversation` (`POST /api/sessions/:id/ask`) |
| 4 Clarify / revise (loop) | specify → translate → `[model_4 assign]` → `[model_4 modify]~` → translate → `[tool_6 compose]` | `cook.js#followup`, `models.js#model4_assignFollowupEvent`, `models.js#model4_modifyAnswer`, `POST /api/sessions/:id/followup`. The loop ends on `acceptance`, on the D key, or after 60 s of inactivity |
| 5 Recall | specify → translate → `[tool_6 match]` → `[model_4 generate]~` → `[tool_4 translate]` | `cook.js#recall`, `tool6_match`, `models.js#model4_generateMemoryAnswer`, `POST /api/sessions/:id/recall` |
| 6 Retrieve clip | specify → translate → `[model_4 match]` → `[tool_5 execute]` | `cook.js#findClip`, `models.js#model4_matchClip`, `public/js/player.js#SegmentPlayer.playSegment` |
| 7 Control playback | specify → translate → `[tool_5 execute]` → playback_state | `cook.js#playback`, `player.js#parsePlaybackInstruction`, `SegmentPlayer.execute` |
