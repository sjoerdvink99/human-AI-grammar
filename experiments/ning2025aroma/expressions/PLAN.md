# PLAN — "System X": a voice-first cooking assistant grounded in a recipe video

The design has no goal, description, representation descriptions, references or images, so the
plan infers them from the expressions. Reading of the design: a recipe **video** is pre-processed
into a time-aligned **recipe knowledge** record (process 1). While the user cooks, a **camera**
is watched and compared against the recipe, producing spoken **alerts** (process 2). The user talks
to the assistant hands-free: ask questions (3), follow up on the last answer (4), ask about what
they already did (5), request a clip of the video (6) and control its playback (7).
A shared **session memory** accumulates everything that happened.

Per the experiment instructions, defaults below are taken without waiting for confirmation.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express, TypeScript run with `tsx` |
| Frontend | React 18 + Vite + TypeScript, single page |
| Models | Local `claude -p --output-format json --json-schema …` with `CLAUDECODE` unset, all calls through `server/llm.ts → callModel()` |
| Speech → text (tool_3, tool_1 transcript) | Whisper-tiny.en via `@huggingface/transformers` on the server (no ffmpeg: the browser decodes audio to 16 kHz PCM and uploads it). Typed input always available as fallback |
| Text → speech (tool_4) | Browser `speechSynthesis` |
| Video decoding (tool_1 audio, tool_2 keyframes, tool_5 clips) | Browser `<video>` + canvas + WebAudio (no ffmpeg installed) |
| Persistence | JSON files under `data/` (recipe knowledge, session memory), uploaded video on disk |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| video_recipe | multimodal | uploaded video file, served by URL | `server/routes`, `web/src/state.ts` |
| transcript | language | timestamped segments `{start,end,text}[]` | `shared/types.ts` |
| recipe_audio | audio | 16 kHz mono PCM (Float32) | browser → `/api/recipe/:id/audio` |
| keyframes | visual* | JPEG frames + timestamp, chosen by frame-difference | `web/src/media/keyframes.ts` |
| visual_descriptions | language* | one description per keyframe (actions, ingredients, tools, food state) | `shared/types.ts` |
| sound_descriptions | language* | one description per time window (sizzling, chopping, boiling…) | `shared/types.ts` |
| recipe_knowledge | record | `{title, duration, segments[{id,start,end,transcript,visual,sound}]}` — time-aligned by code | `shared/types.ts` |
| camera_stream | multimodal | webcam (or a test video played as camera); frames sampled periodically | `web/src/components/CameraPanel.tsx` |
| scene_observation | language | what is visible on the counter/stove now | `shared/types.ts` |
| alignment | evaluation record | `{matched_segment_id, status: on_track/deviation/ahead/unclear, issues[], needs_alert}` | `shared/types.ts` |
| session_memory | record | `{events[{t, kind, text, data}]}` append-only log; versions = count of events | `server/memory.ts` |
| alert | language | short spoken warning/hint | |
| alert_audio / spoken_answer / followup_audio / memory_answer_audio | audio | speechSynthesis utterance | `web/src/speech.ts` |
| utterance / followup / memory_request / clip_request / playback_command | instruction audio | push-to-talk mic recording | `web/src/media/recorder.ts` |
| query / followup_text / memory_query / clip_query / playback_instruction | instruction language | transcribed text | |
| event | label categorical | `step_navigation, ingredient, technique, timing, troubleshooting, progress, other` | |
| followup_event | label categorical | `elaborate, simplify, repeat, clarify, correct` | |
| retrieved_context | record | top segments + memory events by keyword score | `server/retrieve.ts` |
| grounded_prompt | instruction language | composed prompt text | `server/processes/ask.ts` |
| answer (1, 2…) | artifact language | answer text, versions kept in history | |
| memory_evidence | record | matched memory events | |
| memory_answer | language | answer from memory | |
| clip_selection | selection record | `{segment_id, start, end, reason}` | |
| clip | multimodal | the video constrained to [start,end] | `web/src/components/ClipPlayer.tsx` |
| playback_state | categorical | `playing, paused, ended` (+ rate shown) | |

## Transformations

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | tool_1 extract (audio + transcript) | browser `decodeAudio16k()`; server `transcribe()` (whisper) |
| 1 | tool_2 extract keyframes | browser `extractKeyframes()` |
| 1 | model_1 extract~ visual descriptions | `server/processes/ingest.ts → describeKeyframes()` (vision prompt, batched) |
| 1 | model_2 extract~ sound descriptions | `describeSounds()` — Claude cannot hear, so it reads per-window acoustic features (computed by code) + transcript |
| 1 | tool_1 compose | `composeRecipeKnowledge()` time alignment |
| 2 | model_3 extract~ | `observeScene()` (vision) |
| 2 | model_3 evaluate | `evaluateAlignment()` |
| 2 | tool_6 compose | `memory.append('observation')` |
| 2 | model_4 generate~ | `generateAlert()` — only called when `alignment.needs_alert` (code check) |
| 2 | tool_4 translate | `speak()` |
| 3 | human specify | "Ask" push-to-talk (or type) |
| 3 | tool_3 translate | `/api/transcribe` |
| 3 | model_4 assign | `classifyQuery()` |
| 3 | tool_6 match | `retrieve()` keyword scoring over segments + memory, boosted by event |
| 3 | tool_1 compose | `composeGroundedPrompt()` |
| 3 | model_4 generate~ | `answerQuestion()` |
| 3 | tool_4 translate, tool_6 compose | `speak()`, memory append |
| 4 | human specify → tool_3 → model_4 assign → model_4 modify~ → tool_4 → tool_6 → loop | "Follow up" push-to-talk; `classifyFollowup()`, `modifyAnswer()`; answer versions kept and shown |
| 5 | human specify → tool_3 → tool_6 match → model_4 generate~ → tool_4 | "Memory" push-to-talk; `matchMemory()`, `answerFromMemory()` |
| 6 | human specify → tool_3 → model_4 match → tool_5 execute | "Show clip" push-to-talk; `matchClip()`; ClipPlayer constrained to range |
| 7 | human specify → tool_3 → tool_5 execute | "Playback" push-to-talk; `parsePlayback()` deterministic command grammar |

model_1, model_2, model_3, model_4 are distinct prompt roles in `server/prompts.ts`.
model_1/model_3 use image reading; model_4 is the conversational assistant.

## Open choices (defaults taken)

- Routing between voice processes 3–7: separate push-to-talk buttons (keys 1–5) rather than a model router, which would add a step not in the design.
- Process 2 trigger: a loop that runs while "Watch" is on, one cycle at a time, then waits 4 s.
- Alerts only when alignment says `needs_alert`; repeated identical alerts are suppressed.
- Layout: left = recipe video/clip + recipe timeline; centre = camera + latest observation/alignment; right = conversation + session memory.
</content>
</invoke>
