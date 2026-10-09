# PLAN — System X (continuous situated AR assistance)

The design has one process with one loop. It becomes a single-page web app. The laptop webcam stands in for the first-person (AR headset) camera, the mouse pointer for gaze, and pressing and holding on an object for hand-object contact. A canvas over the video stands in for the AR display. Node/Express backend; every model step calls the Claude Code CLI through one function (`server/llm.js#callModel`).

Stack (the repo was empty): Node 20 + Express 4, a vanilla-JS frontend with ES modules and no build step, zod 4 for validated structured output, and `node --test` for tests. Defaults were taken without waiting for confirmation, as instructed.

## Representations

| id | type (role medium) | contents | file |
|---|---|---|---|
| video_stream | artifact visual | webcam MediaStream; JPEG frames captured on demand | public/app.js (`videoStream`) |
| audio_stream | artifact audio | microphone MediaStream fed to speech recognition | public/app.js (`audioStream`) |
| gaze_points* | artifact spatial | `{x,y,t}` normalised pointer samples, rolling 4 s window | public/app.js (`gazePoints`) |
| object_cards* | artifact record | `{id,label,description,embedding[],facts[],user_preferences[],corrections[],history[],version,revisions[]}` | server/memory.js, data/object_cards.json |
| object_detections* | artifact record | `{id,label,bbox[x,y,w,h],polygon[[x,y]…],confidence}` | server/schemas.js `ObjectDetections` |
| user_instruction | instruction language | latest final speech-recognition utterance (or typed fallback) | public/app.js (`userInstruction`) |
| attention_event | selection record | `{type: look\|handle\|speech, object_id, label, bbox, duration_ms, t}` | shared/tools.js `detectAttentionEvent` |
| current_state | artifact record | `{activity, task_goal, focus_object, focus_object_description, user_intent, observations[], uncertainty}` | server/schemas.js `CurrentState` |
| object_embedding | artifact numeric | 24-dim vector over fixed semantic/visual attributes (shown as bars) | server/schemas.js `ObjectEmbedding`, shared/tools.js `EMBEDDING_DIMS` |
| memory_match | artifact record | `{card_id,label,similarity,card}` or `{card_id:null}` when under threshold | shared/tools.js `matchMemory` |
| contextual_state | artifact record | `{situation, focus_object, relevant_memory[], user_preferences[], likely_need, is_known_object, memory_card_id}` | server/schemas.js `ContextualState` |
| feedback_strategy | selection record | `{intervene, modality: visual\|speech\|both\|none, form: highlight\|label\|arrow\|checklist\|warning, urgency, rationale}` | server/schemas.js `FeedbackStrategy` |
| feedback_text | artifact language | short guidance sentence plus an optional ≤4-word AR caption | server/schemas.js `FeedbackText` |
| speech_feedback | artifact audio | speech plan `{utterance, rate, pitch}` synthesised by the browser speechSynthesis | server/schemas.js `SpeechPlan`, public/ar.js `speak` |
| ar_feedback | artifact visual | overlay drawn on the canvas over the video (highlight, caption, arrow) | public/ar.js `renderAR` |
| user_reaction | artifact multimodal | `{frame, utterances[], looked_at[], handled[], explicit, correction_text, window_ms}` | public/app.js `collectReaction` |
| outcome | evaluation record | `{helped, verdict, correction, learned_preferences[], learned_facts[], memory_action, rationale}` | server/schemas.js `Outcome` |

## Transformations (process order)

| # | actor op | function / component | file |
|---|---|---|---|
| 1 | model_1 extract (instance segmentation) | `segmentObjects` → POST /api/segment | server/steps.js |
| 2 | tool_1 translate (speech to text) | Web Speech API `startSpeechToText` | public/app.js |
| 3 | tool_2 select (rule-based gaze/hand-object event) | `detectAttentionEvent` | shared/tools.js |
| 4 | model_2 extract~ (VLM: current state) | `extractCurrentState` | server/steps.js |
| 5 | model_3 translate (multimodal embedding) | `embedObject` | server/steps.js |
| 6 | tool_3 match (cosine similarity) | `matchMemory` | shared/tools.js |
| 7 | model_2 compose~ | `composeContext` | server/steps.js |
| 8 | model_2 select (feedback strategy) | `selectStrategy` | server/steps.js |
| 9 | model_2 generate~ (guidance) | `generateFeedback` | server/steps.js |
| 10 | model_4 translate (text to speech) | `translateToSpeech` (speech plan) + browser speechSynthesis | server/steps.js, public/ar.js |
| 11 | tool_4 translate (AR render) | `renderAR` | public/ar.js |
| 12 | human act | reaction window: speech, gaze, handling, and Helpful/Wrong/Correct buttons | public/app.js |
| 13 | model_2 evaluate~ | `evaluateOutcome` | server/steps.js |
| 14 | model_2 modify~ → back to first state | `updateMemory` (writes object_cards and keeps revisions) | server/steps.js, server/memory.js |

Steps 4–10 run as one streamed request (POST /api/cycle, NDJSON); steps 13–14 run as POST /api/reflect. The loop closes because the card store changes and perception resumes. It repeats until the user presses **Task complete**.

## Images

The design has no images.

## Open choices (defaults taken)

- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema …`) with CLAUDECODE removed. Model per role is set through env vars, default `sonnet`.
- Persistence: a JSON file for object_cards. Everything else lives in memory or the browser.
- Layout: the video with the AR overlay on the left; the pipeline trace and memory cards on the right.
- Gaze/hand proxies: the mouse for gaze; press-and-hold for handling.
- TTS: model_4 produces a speech plan; the browser's speechSynthesis plays it, since the CLI cannot output audio.
