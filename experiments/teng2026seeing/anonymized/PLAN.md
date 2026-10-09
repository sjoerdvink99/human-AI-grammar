# PLAN — System X

The design has one process (14 transformations, 1 loop). It has no goal, description, representation descriptions, references or images, so every identifier's meaning is inferred from its role, medium and position. My reading of the structure:

> A camera-and-voice **guided task assistant**. The user shows the system a scene (camera frame, `r1`), talks to it (microphone, `r2`) and points at things in the frame (click points, `r3*`). A knowledge base of procedure/reference records (`r4*`) is present throughout. The system detects objects, transcribes the speech, works out which object the user means, interprets the request, retrieves matching knowledge, composes a step-by-step plan, picks the current step, speaks it and draws it over the frame. The user performs the step; the system evaluates what they did, then updates the plan and returns to perception for the next round.

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 `frame` | artifact visual | JPEG still captured from the webcam (or an uploaded image) | `client/src/state.ts` (`Frame`) |
| r2 `utterance` | artifact audio | recorded microphone clip (webm/ogg blob) | `state.ts` (`Utterance`) |
| r3 `points*` | artifact spatial* | click/pointing positions on the frame, normalised 0–1 `{x,y,t}` | `state.ts` (`Point`) |
| r4 `knowledge*` | artifact record* | knowledge base entries `{id,title,kind,text,steps[]}`; editable JSON, persisted in `data/knowledge.json` | `shared/types.ts` (`KnowledgeRecord`) |
| r5 `objects*` | artifact record* | detected objects `{id,label,description,box:{x,y,w,h}}` | `shared/types.ts` (`DetectedObject`) |
| r6 `transcript` | instruction language | transcript of r2 | `state.ts` |
| r7 `referent` | selection record | the object the points refer to `{objectId,label,pointIndex,distance}` | `shared/types.ts` (`Referent`) |
| r8 `intent` | artifact record | interpreted request `{goal,question,referentLabel,taskType,keywords[],context}` | `shared/types.ts` (`Intent`) |
| r9 `queryVector` | artifact numeric | weights over a fixed vocabulary derived from r4 | `shared/types.ts` (`QueryVector`) |
| r10 `retrieved` | artifact record | `{matches:[{id,title,score}], records}` top‑k from r4 | `shared/types.ts` (`Retrieval`) |
| r11 `plan` | artifact record | `{goal,steps:[{id,instruction,target,status,expectedOutcome}],sources[]}` | `shared/types.ts` (`Plan`) |
| r12 `currentStep` | selection record | `{stepId,index,reason}` | `shared/types.ts` (`StepSelection`) |
| r13 `guidance` | artifact language | short spoken instruction for the current step | `state.ts` |
| r14 `speech` | artifact audio | synthesised audio of r13 | `state.ts` |
| r15 `card` | artifact visual | instruction card image for the current step (progress rail, instruction, target, guidance, done-when) rendered on a canvas; r1 is not in the preceding state, so it is not an overlay on the frame | `client/src/card.ts` |
| r16 `attempt` | artifact multimodal | what the user did: new frame + optional voice note/typed note | `state.ts` (`Attempt`) |
| r17 `verdict` | evaluation record | `{success,confidence,feedback,observed}` | `shared/types.ts` (`Verdict`) |

## Transformations (process order)

| # | step | implementation | file |
| --- | --- | --- | --- |
| 1 | `[model_1 extract]` r1+r2+r3 → r5* | `detectObjects` (Claude vision via CLI, JSON, validated boxes) | `server/steps.ts` |
| 2 | `[tool_1 translate]` r2 → r6 | `transcribe`: browser Web Speech API during recording; typed fallback; editable | `client/src/speech.ts` |
| 3 | `[tool_2 select]` r3+r5 → r7 | `selectReferent`: point-in-box / nearest centre | `shared/geometry.ts` |
| 4 | `[model_2 extract]~` r1+r5+r6+r7 → r8 | `extractIntent` | `server/steps.ts` |
| 5 | `[model_3 translate]` r8 → r9 | `embedIntent`: Claude scores each vocabulary dimension 0–1 (separate prompt/config) | `server/steps.ts` |
| 6 | `[tool_3 match]` r9+r4 → r10 | `matchKnowledge`: cosine similarity vs TF‑IDF vectors of r4 | `shared/retrieval.ts` |
| 7 | `[model_2 compose]~` r8+r10 → r11 | `composePlan` | `server/steps.ts` |
| 8 | `[model_2 select]` r11 → r12 | `selectStep` | `server/steps.ts` |
| 9 | `[model_2 generate]~` r11+r12 → r13 | `generateGuidance` | `server/steps.ts` |
| 10 | `[model_4 translate]` r13 → r14 | `synthesizeSpeech`: macOS `say` → WAV; browser speechSynthesis fallback | `server/tts.ts` |
| 11 | `[tool_4 translate]` r11+r12+r13 → r15 | `renderStepCard` on canvas | `client/src/card.ts` |
| 12 | `[human act]` → r16 | "Do the step" panel: play speech, view card, capture new frame + note, "I did it" | `client/src/App.tsx` |
| 13 | `[model_2 evaluate]~` r11+r16 → r17 | `evaluateAttempt` | `server/steps.ts` |
| 14 | `[model_2 modify]~` r11+r16+r17 → r1… (loop) | `modifyPlan`: updates step statuses; the round is archived and the app returns to the capture state (new frame/voice/points) with the updated plan carried as context | `server/steps.ts` |

All model calls go through one function `callModel()` in `server/provider.ts` (Claude Code CLI, `claude -p --output-format json`, CLAUDECODE removed). `model_1..model_4` are distinct configurations (system prompt, tools, model) in `server/models.ts`.

## Choices left open (defaults taken)

- Stack: Vite + React + TypeScript client, Express (tsx) server, vitest tests. No DB; knowledge base in a JSON file.
- Pipeline runs automatically from step 1 to step 11 after the user presses **Run**; each step shows status, output and a "Regenerate" control for `~` steps.
- Loop closes when the user presses "Next round" after seeing the verdict; earlier rounds kept in a History panel.
- Model: CLI default model, override with `CLAUDE_MODEL`.
- Deviation: speech recognition (tool_1) and speech synthesis (model_4) can't be done with Claude; ASR uses the browser, TTS uses macOS `say` behind the same provider abstraction.
