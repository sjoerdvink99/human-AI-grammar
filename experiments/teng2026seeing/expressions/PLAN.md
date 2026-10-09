# PLAN — System X (gaze-aware, memory-augmented assistant)

The design has one process: a closed sensing → feedback → learning loop. It has no goal, description, representation notes, references or images. From the identifiers I read it as a **wearable/AR-style proactive assistant**. It watches the camera and microphone, notices what the user is looking at, recalls what it knows about that object from a memory of *object cards*, gives spoken and on-screen feedback, watches how the user reacts, and updates its memory. Then it starts again.

The web app simulates the headset in a browser. The webcam is the egocentric video. The mic plus the Web Speech API gives the audio and transcript. The pointer position over the video stands in for eye gaze. A canvas overlay on the video stands in for the AR display.

## Stack (default taken, not confirmed — per experiment instructions)
- Backend: Node 20 + Express (plain ESM JavaScript), `zod` for validating model outputs.
- Frontend: static HTML + vanilla ES modules (no build step), served by Express.
- Model provider: one function `callModel()` in `server/llm.js` spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Images are passed as temp files that the CLI reads with its `Read` tool.
- Persistence: `object_cards` stored in `data/object_cards.json`. Cycle history is kept in memory in the browser.
- Tests: `node --test` for the deterministic tools and validators.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| video_stream | artifact visual | live webcam `<video>`; JPEG frames captured per step | public/js/sensors.js |
| audio_stream | artifact audio | microphone, consumed by SpeechRecognition | public/js/sensors.js |
| gaze_points* | artifact spatial | `{x,y,t}` normalized pointer samples over the video (gaze proxy), rolling window | public/js/sensors.js |
| object_cards* | artifact record | memory: `{id,label,name,description,attributes,embedding[32],notes[],interactions[],first_seen,last_seen}` | server/memory.js, data/object_cards.json |
| object_detections* | artifact record | `{id,label,bbox:[x,y,w,h] normalized,confidence,description}` | server/steps.js (model_1) |
| user_instruction | instruction language | transcript of what the user said in the window (may be empty) | public/js/sensors.js (tool_1) |
| attention_event | selection record | `{detection_id,label,bbox,dwell_ms,fixation,trigger:'gaze_dwell'|'speech_reference',instruction}` | public/js/tools.js (tool_2) |
| current_state | artifact record | `{focus_object{label,description,visual_attributes[]},scene,user_activity,user_intent,instruction}` | server/steps.js (model_2 extract) |
| object_embedding | artifact numeric | 32 named semantic dimensions in 0..1, shown as bars | server/steps.js (model_3) |
| memory_match | artifact record | `{matched,card_id,similarity,card,candidates[]}` | server/tools.js (tool_3) |
| contextual_state | artifact record | `{summary,focus_object,is_known_object,recalled_facts[],user_need,urgency,should_interrupt}` | server/steps.js (model_2 compose) |
| feedback_strategy | selection record | `{strategy∈{stay_silent,inform,remind,suggest,warn,answer,ask_clarification},modality∈{speech,ar,both},reason}` | server/steps.js (model_2 select) |
| feedback_text | artifact language | ≤ 30-word utterance | server/steps.js (model_2 generate) |
| speech_feedback | artifact audio | `speechSynthesis` utterance | public/js/feedback.js (model_4) |
| ar_feedback | artifact visual | canvas overlay: highlight box + callout + strategy badge | public/js/feedback.js (tool_4) |
| user_reaction | artifact multimodal | reaction window: frame after feedback + transcript + gaze stats + dismiss | public/js/app.js (human act) |
| outcome | evaluation record | `{result∈{followed,acknowledged,ignored,rejected,unclear},helpfulness 0..1,evidence,learned_facts[]}` | server/steps.js (model_2 evaluate) |

## Transformations (process order)

| # | actor op | implementation | file |
|---|---|---|---|
| 1 | model_1 extract | `model1Extract` — vision detection on current frame | server/steps.js |
| 2 | tool_1 translate | `tool1Transcribe` — Web Speech API transcript of the window | public/js/sensors.js |
| 3 | tool_2 select | `tool2SelectAttention` — dwell fixation / speech-label hit test | public/js/tools.js |
| 4 | model_2 extract~ | `model2Extract` | server/steps.js |
| 5 | model_3 translate | `model3Embed` — 32-dim interpretable embedding | server/steps.js |
| 6 | tool_3 match | `tool3Match` — cosine vs card embeddings + label check | server/tools.js |
| 7 | model_2 compose~ | `model2Compose` | server/steps.js |
| 8 | model_2 select | `model2SelectStrategy` (enum, validated) | server/steps.js |
| 9 | model_2 generate~ | `model2Generate` | server/steps.js |
| 10 | model_4 translate | `model4Speak` — speechSynthesis | public/js/feedback.js |
| 11 | tool_4 translate | `tool4RenderAR` — canvas overlay | public/js/feedback.js |
| 12 | human act | reaction window (speak / look / act / dismiss) | public/js/app.js |
| 13 | model_2 evaluate~ | `model2Evaluate` | server/steps.js |
| 14 | model_2 modify~ | `model2ModifyCards` → applied to memory; loop to start | server/steps.js, server/memory.js |

model_1, model_2 and model_3 are distinct prompts and configs (model_2 shares one "assistant" system prompt). model_4 cannot be Claude because Claude does not produce audio, so it uses browser TTS behind `model4Speak`.

## Loop & triggers (design has no description — my defaults)
- **Auto mode** (toggle): the cycle restarts after each `model_2 modify`. **Step mode**: the "Run one cycle" button.
- If tool_2 finds no attention event within the observation window (6 s), the cycle restarts in code, without model calls after model_1. This is a check in code, not a new step.
- If the strategy is `stay_silent`, steps 9–11 produce empty text/overlay but still flow through, so the loop stays as designed.

## Images
None in the design.

## Open choices → defaults
model: `haiku` alias (latency), override with `MODEL` env · gaze: pointer/touch proxy · TTS: browser · layout: video+overlay left, pipeline trace right, memory cards bottom · persistence: JSON file.
