# PLAN — implementing "System X" from design.json

The design has 7 processes, no names, no descriptions, no representation descriptions,
no references and no images. Every identifier's content is therefore inferred from its
role/medium, the actors, and how processes connect. Interpretation chosen (default taken
without waiting, per the experiment instructions):

> **A voice-first assistant for following a how-to video.** A video (r1) is indexed
> offline (process 1). While the user performs the task, the system looks at a snapshot
> of their workspace and tells them how they are doing (process 2). The user talks to the
> assistant by voice: asks questions (3), refines the last answer (4), asks about what
> happened earlier in the session (5), asks to be shown a part of the video (6), and
> controls playback of that clip by voice (7). All output is spoken.

Why: every human step is `specify` with `instruction audio`, every answer is turned into
audio by a tool, and the video is `multimodal`; process 2 brings a second multimodal input
(r8) that is evaluated against the video index — the user's own work.

## Stack
- Node 20 + TypeScript. Backend: Express (run with `tsx`). Frontend: React + Vite.
- Model provider: one function `callModel()` in `server/model.ts` that spawns
  `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from env.
  Images are passed as file paths with only the `Read` tool enabled.
- Media: `ffmpeg-static` (no system ffmpeg present). Speech-to-text: local Whisper
  (`@huggingface/transformers`, `onnx-community/whisper-base.en`).
- TTS: browser `speechSynthesis`.
- Persistence: JSON files under `data/`.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact multimodal | uploaded how-to video file + metadata (`VideoAsset`) | server/types.ts, data/videos/<id>/ |
| r2 | artifact language | text carried in the container: embedded subtitle track and title/comment tags (may be empty) | server/tools/tool1.ts |
| r3 | artifact audio | 16 kHz mono audio track (wav) | server/tools/tool1.ts |
| r4 | artifact visual * | keyframes `{t, path}` sampled evenly | server/tools/tool2.ts |
| r5 | artifact language * | one visual caption per keyframe `{t, caption}` | server/pipeline.ts (model_1) |
| r6 | artifact language * | timestamped speech segments `{start,end,text}` | server/asr.ts (model_2) |
| r7 | artifact record | video index: title, duration, segments `{index,start,end,speech,visual,subtitles}` | server/types.ts |
| r8 | artifact multimodal | snapshot of the user's workspace (webcam frame or uploaded photo) + capture time | client ScenePanel |
| r9 | artifact record | session record: current segment, progress log, dialogue log (versions r9_1→r9_2→r9_3 are appends) | server/tools/tool6.ts |
| r10 | artifact language | description of what the user's snapshot shows | model_3 extract |
| r11 | evaluation record | `{segmentIndex, status, matches, issues[], suggestion}` | model_3 evaluate |
| r12 | artifact language | short spoken progress feedback | model_4 generate |
| r13, r20, r24, r29 | artifact audio | speech of r12 / r19 / r19_2 / r28 | client tts.ts (tool_4) |
| r14, r21, r25, r30, r34 | instruction audio | recorded voice command (push-to-talk) | client useRecorder |
| r15, r22, r26, r31, r35 | instruction language | transcript of the voice command | tool_3 (Whisper) |
| r16 | label categorical | question type ∈ {video_content, visual_detail, my_progress, next_step, general} | model_4 assign |
| r17 | artifact record | context retrieved for the question (segments, latest scene, progress) | tool_6 match |
| r18 | instruction language | composed answer prompt | tool_1 compose |
| r19 | artifact language | spoken answer; r19_2 = refined answer (all versions kept) | model_4 generate/modify |
| r23 | label categorical | refinement type ∈ {shorter, more_detail, simpler, rephrase, repeat, correct} | model_4 assign |
| r27 | artifact record | session-log entries matching the history question | tool_6 match |
| r28 | artifact language | answer about session history | model_4 generate |
| r32 | selection record | `{start, end, segmentIndices, reason}` within the video | model_4 match |
| r33 | artifact multimodal | the clip being played (video + [start,end]) | client Player (tool_5) |
| r36 | artifact categorical | playback action ∈ {play, pause, replay, slower, faster, normal_speed, back, forward, stop} | tool_5 execute |

## Transformations (process order)

| # | actor op | implementation |
|---|---|---|
| P1 | tool_1 extract | `extractTracks()` server/tools/tool1.ts |
| P1 | tool_2 extract | `extractKeyframes()` server/tools/tool2.ts |
| P1 | model_1 extract~ | `captionKeyframes()` server/pipeline.ts |
| P1 | model_2 extract~ | `transcribeSpeech()` server/asr.ts |
| P1 | tool_1 compose | `composeIndex()` server/tools/tool1.ts |
| P2 | model_3 extract~ | `describeScene()` server/processes.ts |
| P2 | model_3 evaluate | `evaluateProgress()` |
| P2 | tool_6 compose | `session.recordProgress()` server/tools/tool6.ts |
| P2 | model_4 generate~ | `generateFeedback()` |
| P2 | tool_4 translate | `speak()` client/src/tts.ts |
| P3 | human specify | push-to-talk "Ask" |
| P3 | tool_3 translate | `transcribe()` POST /api/transcribe |
| P3 | model_4 assign | `classifyQuestion()` |
| P3 | tool_6 match | `session.matchContext()` |
| P3 | tool_1 compose | `composeAnswerPrompt()` |
| P3 | model_4 generate~ | `answerFromPrompt()` |
| P3 | tool_4 translate | `speak()` |
| P3 | tool_6 compose | `session.recordAnswer()` |
| P4 | human specify / tool_3 | push-to-talk "Refine" |
| P4 | model_4 assign | `classifyRefinement()` |
| P4 | model_4 modify~ | `modifyAnswer()` |
| P4 | tool_4 / tool_6 compose | `speak()`, `session.recordRefinement()` → loop |
| P5 | human / tool_3 / tool_6 match / model_4 generate~ / tool_4 | "History" mode, `session.matchHistory()`, `answerHistory()` |
| P6 | human / tool_3 / model_4 match / tool_5 execute | "Find in video" mode, `locateClip()`, client `Player.playClip()` |
| P7 | human / tool_3 / tool_5 execute | "Player" mode, client `parsePlaybackCommand()` + `Player.apply()` |

## Images
None in the design.

## Open choices (defaults taken)
- Process triggers: P1 on upload; P2 on "Check my progress" (optionally every N s); P3–P7
  via separate push-to-talk buttons/shortcuts (the design gives no router step, so modes are explicit).
- Typed fallback for each voice mode (for testing / no microphone).
- Models: model_1 = haiku (many frames), model_3 & model_4 = sonnet; env-overridable.
