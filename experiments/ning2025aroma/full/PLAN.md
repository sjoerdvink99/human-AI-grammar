# PLAN — System X (non-visual cooking assistant)

The design has no references and no images, so the plan comes only from the expressions, the representation descriptions, and the process descriptions.
Following the experiment instructions, I chose my own recommended defaults below and did not wait for confirmation.

## Stack (empty repository → minimal stack)

- **Backend:** Node 20 + Express (ESM, plain JavaScript, no build step). Persistence uses JSON files under `data/`.
- **Frontend:** static HTML with vanilla ES modules, served by Express. Two modes:
  - **Prepare**: offline recipe preprocessing, usually done by a helper.
  - **Cook**: runtime assistance for the blind or low-vision cook. It is keyboard- and voice-first, uses aria-live regions, and has high contrast.
- **Models:** every model step goes through one function, `callModel()` in `server/llm.js`. It runs the local `claude -p --output-format json` with `CLAUDECODE` removed from the environment, `--json-schema` for record outputs, and the `Read` tool for image inputs. The model per role can be set with env vars `MODEL_1..MODEL_4`.
- **Tests:** `node --test` for the deterministic tools, and `node --check` for syntax.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| video_recipe | uploaded video file + URL | instructional cooking video | `server/store.js`, `data/recipes/<id>/video.*` |
| transcript | `Sentence[] {index,start,end,text}` | spoken instructions as sentences | `server/tools.js#tool1_segmentTranscript` |
| recipe_audio | `AudioBuffer` (browser) | video audio track | `public/js/prepare.js#tool1_extractAudio` |
| keyframes* | JPEG per sentence | frame matching each sentence | `public/js/prepare.js#tool2_extractKeyframes`, `data/recipes/<id>/keyframes/` |
| visual_descriptions* | `string[]` per sentence | steps/ingredients seen | `server/models.js#model1_extractVisual` |
| sound_descriptions* | `string[]` per sentence | environmental sounds | `server/models.js#model2_extractSound` |
| recipe_knowledge | JSON record `{title,duration,ingredients,steps[{index,start,end,text,visual,sound,keyframe}]}` | structured recipe | `server/tools.js#tool1_composeRecipe` |
| camera_stream | `MediaStream` (getUserMedia, rear camera) | live first-person feed | `public/js/cook.js` |
| session_memory | JSON record `{entries[]}`, versioned by appending | observation and conversation log | `server/tools.js#tool6_*`, `data/sessions/<id>.json` |
| scene_observation | string | current activity | `server/models.js#model3_extractScene` |
| alignment | record `{step_index,status,deviation,should_alert,confidence}` | match/deviation vs recipe | `server/models.js#model3_evaluateAlignment` |
| alert / alert_audio | string / speech | corrective guidance | `model4_generateAlert`, `public/js/speech.js#tool4_speak` |
| utterance, followup, memory_request, clip_request, playback_command | microphone audio (Web Speech) | spoken input | `public/js/speech.js#tool3_listen` |
| query, followup_text, memory_query, clip_query, playback_instruction | string | transcriptions (typed fallback) | `public/js/cook.js` |
| event | one of `recipe_step, ingredient, doneness_check, sensory_description, technique, safety, other` | request type | `model4_assignEvent` |
| followup_event | one of `more_detail, added_sensory_info, disagreement, new_question, acceptance` | follow-up type | `model4_assignFollowupEvent` |
| retrieved_context | record `{history[], recipe_steps[], current_step}` | relevant past entries | `tool6_match` |
| grounded_prompt | string | state-specific prompt | `tool1_composeGroundedPrompt` |
| answer (_1,_2…) | string, versions kept in a thread | text answer | `model4_generateAnswer`, `model4_modifyAnswer` |
| spoken_answer / followup_audio / memory_answer_audio | speech | TTS | `tool4_speak` |
| memory_evidence | record (entries) | past entries for recall | `tool6_match` |
| memory_answer | string | recall answer | `model4_generateMemoryAnswer` |
| clip_selection | record `{step_index,start,end,reason}` (validated against transcript) | segment | `model4_matchClip` |
| clip | segment of video in `<video>` | played segment | `public/js/player.js#tool5_playSegment` |
| playback_state | `playing / paused / stopped` | categorical | `public/js/player.js#tool5_executeCommand` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| 1 | tool_1 extract | upload video; decode audio track (Web Audio); transcript from uploaded captions (VTT/SRT) or in-browser Whisper; segmentation into sentences on the server | `prepare.js`, `server/tools.js` |
| 1 | tool_2 extract | keyframe per sentence: sample frames in the span, pick the most stable or sharpest one | `prepare.js#tool2_extractKeyframes` |
| 1 | model_1 extract~ | Claude with images (batched) → visual descriptions | `server/models.js` |
| 1 | model_2 extract~ | sound description (see open choice 3) | `server/models.js` |
| 1 | tool_1 compose | build recipe_knowledge JSON | `server/tools.js` |
| 2 | model_3 extract~ | camera frame + recipe → scene_observation | `server/models.js` |
| 2 | model_3 evaluate | observation + recipe + recent memory → alignment | `server/models.js` |
| 2 | tool_6 compose | append observation and alignment to memory | `server/tools.js` |
| 2 | model_4 generate~ | alert when `should_alert` (with a repeat-suppression check in code) | `server/models.js` |
| 2 | tool_4 translate | speechSynthesis | `speech.js` |
| 3 | human specify, tool_3 translate | push-to-talk (Space) with Web Speech API, or typed text | `cook.js`, `speech.js` |
| 3 | model_4 assign | event classification | `models.js` |
| 3 | tool_6 match | keyword/recency retrieval | `tools.js` |
| 3 | tool_1 compose | event-specific prompt template | `tools.js` |
| 3 | model_4 generate~ | answer | `models.js` |
| 3 | tool_4 translate, tool_6 compose | speak; store Q&A | `speech.js`, `tools.js` |
| 4 | human specify … tool_6 compose (loop) | follow-up window after each answer; assign → modify → speak → store; loops until acceptance or 60 s of inactivity | `cook.js`, `server/index.js` |
| 5 | specify/translate/match/generate/translate | "Recall" mode (key R) | same files |
| 6 | specify/translate/model_4 match/tool_5 execute | "Find clip" mode (key V) | same files + `player.js` |
| 7 | specify/translate/tool_5 execute | "Video control" mode (key P), parsed deterministically | `player.js` |

## Open choices and defaults taken

1. **Model provider:** local Claude Code CLI, behind `callModel()`. Defaults: `MODEL_1`/`MODEL_2` = sonnet (offline), `MODEL_3`/`MODEL_4` = haiku (runtime latency).
2. **Transcript source (tool_1):** no ffmpeg or Whisper is installed. The video is decoded in the browser, and the transcript comes from an uploaded caption file. If none is given, Whisper runs in the browser via transformers.js from a CDN.
3. **Audio-language model (model_2):** Claude has no audio input. As a substitute, each sentence's audio is turned into a spectrogram image plus numeric loudness features, and Claude interprets those. This is swappable in `callModel` or `model2_extractSound`, and it is flagged in NOTES.md.
4. **Speech in/out (tool_3/tool_4):** browser Web Speech API (SpeechRecognition and speechSynthesis). Typed fallback.
5. **Routing between processes 3–7:** explicit modes on one screen (Space = ask or follow-up, R = recall, V = find clip, P = video control). After an answer, Space routes to follow-up (process 4) until acceptance or 60 s of inactivity. No extra classification step is added.
6. **Monitoring cadence:** a frame about every 2 s, but cycles never overlap. In practice the cycle length is bounded by model latency.
7. **Persistence:** JSON files in `data/`.
8. **Layout:** two tabs, Prepare and Cook. Cook is a large-type, high-contrast single column with an aria-live log.
