# PLAN — implementing "System X" from design.json

The design has no goal, description, representation descriptions, references or images.
Every identifier is opaque (`r1` … `r25`), so their meaning is inferred from roles, media,
the order of operations, and which representations survive between states.
This plan records that inference; it was taken as the default without waiting for confirmation.

## Inferred interpretation

The input state is a **multimodal artifact + a record + a visual + a collection of texts**.
A tool *decomposes* the multimodal artifact into **many images and one audio track** → it is a **video**
(frames + soundtrack). The accompanying record, image and texts are therefore read as the
video's **metadata**, its **thumbnail**, and its **viewer comments**.

The pipeline turns the video into an understanding of its content, uses embeddings to keep
the comments relevant to that content, derives the questions viewers raise, answers them
grounded in the video, and composes everything into a **graph (a question/answer map of the
video)**. Users then explore it by selecting a node and asking a follow-up (process 2), or by
asking a new question about the whole video (process 3).

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 `video` | artifact multimodal | uploaded video file (mp4/webm) | `src/components/InputForm.tsx`, `data/<id>/video.*` |
| r2 `metadata` | artifact record | `{title, channel, url, description, publishedAt}` | `shared/types.ts` `Metadata` |
| r3 `thumbnail` | artifact visual | image (uploaded, or a captured frame) | `data/<id>/thumbnail.jpg` |
| r4 `comments` | artifact language* | viewer comments, one per item | `shared/types.ts` `Comment` |
| r5 `frames` | artifact visual* | sampled keyframes with timestamps | `data/<id>/frames/*.jpg` |
| r6 `audio` | artifact audio | 16 kHz mono PCM soundtrack | `data/<id>/audio.f32` |
| r7 `transcript` | artifact record | `{segments:[{start,end,text}]}` | `Transcript` |
| r8 `segments` | artifact multimodal* | frame + aligned transcript text per time window | `Segment` |
| r9 `segmentDescriptions` | artifact language* | description of what happens/is said in each segment | `Segment.description` |
| r10 `summary` | artifact language | overall summary of the video | `Analysis.summary` |
| r11 `topics` | artifact language* | key topics / sections of the video | `Analysis.topics` |
| r12 `summaryVector` | artifact numeric | topic-space vector of the summary | `Analysis.summaryVector` |
| r13 `commentVectors` | artifact numeric* | topic-space vector per comment | `Analysis.commentVectors` |
| r14 `relevanceScores` | evaluation numeric* | cosine similarity comment↔video | `Analysis.relevance` |
| r15 `relevantComments` | selection language* | comments above threshold (top-k) | `Analysis.relevantComments` |
| r16 `questions` | artifact language* | questions/themes viewers raise | `Analysis.questions` |
| r17 `questionTopics` | selection language* | per question, the topics it relates to | `Analysis.questionTopics` |
| r18 `questionComments` | selection language* | per question, the supporting comments | `Analysis.questionComments` |
| r19 `answers` | artifact language* | grounded answer per question | `Analysis.answers` |
| r20 `graph` | artifact graph | tree: video root → question nodes (with answers) → follow-ups | `QAGraph` |
| r21 `selectedNode` | selection language | the node text the user clicked | `GraphView` state |
| r22 `followUp` | instruction language | the user's follow-up on that node | `NodePanel` |
| r23 `followUpAnswer` | artifact language | model answer to the follow-up | added as child node |
| r24 `newQuestion` | instruction language | a question about the whole video | `AskBar` |
| r25 `newAnswer` | artifact language | model answer | added as top-level node |

## Transformations

| process | step | actor/op | code |
| --- | --- | --- | --- |
| 1 | r1 → r5 + r6 | tool_1 decompose | `src/lib/decompose.ts` (browser: `<video>`+canvas frames, WebAudio resample) |
| 1 | r6 → r7 | model_1 translate | `server/model.ts` `transcribe()` (local Whisper, see NOTES) |
| 1 | r5 + r7 → r8 | tool_1 compose | `server/tools.ts` `composeSegments()` |
| 1 | r8 → r9 | model_2 generate~ | `server/pipeline.ts` `describeSegments()` (Claude, reads frame images) |
| 1 | r9 + r7 + r2 → r10 + r11 | model_3 generate~ | `server/pipeline.ts` `summarize()` |
| 1 | r10 + r4 (+r11 axes) → r12 + r13 | model_4 translate | `server/pipeline.ts` `embed()` |
| 1 | r12 + r13 → r14 | tool_2 match | `server/tools.ts` `matchComments()` |
| 1 | r14 + r4 → r15 | tool_2 select | `server/tools.ts` `selectComments()` |
| 1 | r15 + r10 + r11 → r16 | model_5 generate~ | `server/pipeline.ts` `generateQuestions()` |
| 1 | r16 + r11 + r15 → r17 + r18 | tool_3 select | `server/tools.ts` `selectEvidence()` |
| 1 | r16 + r17 + r18 + r10 → r19 | model_5 generate~ | `server/pipeline.ts` `answerQuestions()` |
| 1 | r16 + r19 + r10 → r20 | tool_3 compose | `server/tools.ts` `composeGraph()` |
| 2 | r20 → r21 | human select | `src/components/GraphView.tsx` click node |
| 2 | → r22 | human specify | `src/components/NodePanel.tsx` follow-up field |
| 2 | r20+r21+r22+r10+r2 → r23 | model_5 generate~ | `server/interact.ts` `answerFollowUp()` |
| 2 | r23 → r20 | tool_3 compose | `server/tools.ts` `addChild()` (loop back) |
| 3 | → r24 | human specify | `src/components/AskBar.tsx` |
| 3 | r20+r24+r10+r2 → r25 | model_5 generate~ | `server/interact.ts` `answerQuestion()` |
| 3 | r25 → r20_2 | tool_3 compose | `server/tools.ts` `addRoot()`; versions kept in `graphVersions` |

## Open choices and defaults taken

- Stack: Vite + React + TypeScript frontend, Express (TypeScript via tsx) backend, single package.
- Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE unset) behind
  `callModel()` in `server/model.ts`. Audio cannot be given to the CLI, so model_1 uses a local
  Whisper model (transformers.js) behind the same module; a subtitle file (.srt/.vtt) can be supplied instead.
- Embeddings (model_4): the CLI has no embedding endpoint, so the model *translates* each text into a
  vector of 0–1 scores over the video's topics (r11) — a model-produced, fixed-dimension numeric vector.
- Persistence: JSON + files per project under `data/`.
- Layout: left column = video + metadata + thumbnail + summary; centre = graph; right = node panel; top = ask bar; a collapsible "Pipeline" drawer shows every intermediate representation.
