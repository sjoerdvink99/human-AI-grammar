# PLAN — implementing "System X" from design.json

The design has nine processes, but no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier is opaque (`r1` … `r44`), so the meaning of each one comes from its role, medium, actor and position in the flow.
The confirmation step was not run interactively: I took the recommended default for each open choice below.

## Interpretation (the whole system)

The structure points to a **context-aware life-logging journal**:

* **P1** – onboarding interview that ends with a set of *moment triggers* (`r5*`, categorical instructions).
* **P2** – onboarding that sets the journal's *purpose* (`r9`) and its *writing style* (`r12`).
* **P3** – *automatic capture*. Live sensing (camera frame `r13`, location `r14`, ambient audio `r15`, speech audio `r16`) is labelled by three separate models plus one tool. A deterministic rule (`tool_1 evaluate`) checks the labels against the triggers `r5`. When one matches, the app takes a photo (`r22`) and shows a visual cue (`r23`) asking the user to record a voice note (`r24`).
* **P4** – *manual capture*. The user presses capture (`r25`), and the same photo → cue → voice-note path follows.
* **P5** – turning a capture into a memory: transcription, context extraction, a photo caption, a sound label, a composed moment record, and a generated journal entry (`r35`) plus a follow-up question (`r36`). The memory is then added to the memory collection (`r28_1 → r28_2`).
* **P6** – voice conversation about an entry. The user answers the follow-up question, the entry is revised, a new question is asked, and the result is saved (a loop).
* **P7** – story building. The model proposes themes from the memories (`r39*`), the user selects some (`r40*`), and the model writes a story (`r41`).
* **P8** – voice editing of the story (a loop).
* **P9** – composing the story and its photos into a multimodal page (`r44`).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 interviewPrompt | instruction language | onboarding prompt, which the user can extend | public/app.js, server/models.js |
| r2 interviewQuestions* | instruction language* | 4–6 questions about what the user wants to remember | server/models.js `model7_generateQuestions` |
| r3 interviewAnswers | instruction language | the user's answers (form) | public/app.js |
| r4 candidateTriggers* | artifact categorical* | 6–10 triggers `{label, signal∈{visual,speech,sound,place}, keywords[]}` | server/models.js `model7_generateTriggers` |
| r5 triggers* | instruction categorical* | the selected triggers, stored in the profile | server/store.js |
| r6 purposePrompt | instruction language | onboarding prompt | public/app.js |
| r7 purposeOptions* | artifact language* | 4–5 candidate journal purposes | `model7_generatePurposes` |
| r8 purposeChoice | instruction categorical | the chosen purpose | UI |
| r9 journalGoal | instruction language | goal statement built from the chosen purpose | `model7_translateGoal` |
| r10 styleSamples* | artifact language* | 3–4 sample paragraphs in different voices | `model7_generateStyleSamples` |
| r11 styleChoice | instruction categorical | the chosen sample | UI |
| r12 styleGuide | instruction language | a written style guide based on the chosen sample | `model7_translateStyleGuide` |
| r13 liveFrame | artifact visual | webcam frame (or an uploaded photo) | public/sensing.js |
| r14 liveLocation | artifact spatial | geolocation `{lat,lon,accuracy}` (or a manual entry) | public/sensing.js |
| r15 ambientAudio | artifact audio | short ambient clip + acoustic features | public/sensing.js |
| r16 speechAudio | artifact audio | live speech stream (recognised snippet + loudness) | public/sensing.js |
| r17 visualLabels* | label categorical* | objects/scenes in the frame | `model1_extractVisualLabels` |
| r18 speechLabel | label categorical | one of a fixed set of speech moments | `model2_assignSpeechLabel` |
| r19 soundLabels* | label categorical* | ambient sound classes (fixed set) | `model3_assignSoundLabels` |
| r20 placeLabel | label categorical | saved place / new place / unknown | server/tools.js `tool3_extractPlaceLabel` |
| r21 captureDecision | label categorical | `capture` or `skip`, plus the matched trigger | `tool1_evaluateTriggers` |
| r22 photo | artifact visual | the captured still | public/sensing.js `tool1_executeCapture` |
| r23 captureCue | instruction visual | on-screen flash and overlay asking for a voice note | public/app.js |
| r24 voiceNote | artifact audio | recorded voice note | public/sensing.js |
| r25 manualCapture | instruction categorical | the capture button / capture mode | public/app.js |
| r26 captureLocation | artifact spatial | location at capture time | |
| r27 captureTime | artifact numeric | timestamp (+ ambient loudness level) | |
| r28* memories | artifact record* | saved memories | server/store.js |
| r29 voiceTranscript | artifact language | transcript of `r24` | `model4_translateSpeech` |
| r30 contextTags* | label record* | `{type, value}` tags for time/place/people/keywords | `tool2_extractContext` |
| r31 contextSummary | artifact language | a one-line context sentence | `tool2_extractContext` |
| r32 photoCaption | artifact language | caption of the photo | `model5_generateCaption` |
| r33 soundLabel | label categorical | dominant ambient sound at capture | `model3_assignSoundLabels` |
| r34 moment | artifact record | composed moment record | `tool1_composeMoment` |
| r35 entry | artifact language | journal entry (versioned) | `model6_generateEntry` / `model6_modifyEntry` |
| r36 followUp | instruction language | follow-up question to the user | same |
| r37 replyAudio | artifact audio | voice answer | UI |
| r38 replyText | artifact language | transcript of the answer | `model4_translateSpeech` |
| r39 themes* | artifact language* | candidate story themes, each listing its memory ids | `model6_extractThemes` |
| r40 selectedThemes* | selection categorical* | the chosen themes | UI |
| r41 story | artifact language | narrative story | `model6_generateStory` / `model6_modifyStory` |
| r42 editAudio | instruction audio | spoken edit request | UI |
| r43 editText | instruction language | transcript of the edit request | `model4_translateSpeech` |
| r44 storyPage | artifact multimodal | HTML page with the story and photos | `tool1_composeStoryPage` |

## Transformations (process order)

| P | step | actor | implementation | file |
|---|---|---|---|---|
| 1 | r1→r2* | model_7 generate | `model7_generateQuestions` | server/models.js |
| 1 | r2*→r3 | human specify | answer form | public/app.js |
| 1 | r3→r4* | model_7 generate | `model7_generateTriggers` | server/models.js |
| 1 | r4*→r5* | human select | toggle chips + Save | public/app.js |
| 2 | r6→r7* | model_7 generate | `model7_generatePurposes` | server/models.js |
| 2 | r7*→r8 | human select | radio cards | public/app.js |
| 2 | r8→r9 | model_7 translate | `model7_translateGoal` | server/models.js |
| 2 | r9→r10* | model_7 generate | `model7_generateStyleSamples` | server/models.js |
| 2 | r10*→r11 | human select | radio cards | public/app.js |
| 2 | r11→r12 | model_7 translate | `model7_translateStyleGuide` | server/models.js |
| 3 | →r17* | model_1 extract | `model1_extractVisualLabels` (vision) | server/models.js |
| 3 | →r18 | model_2 assign | `model2_assignSpeechLabel` | server/models.js |
| 3 | →r19* | model_3 assign | `model3_assignSoundLabels` | server/models.js |
| 3 | →r20 | tool_3 extract | `tool3_extractPlaceLabel` | server/tools.js |
| 3 | →r21 | tool_1 evaluate | `tool1_evaluateTriggers` | server/tools.js |
| 3/4 | →r22+r23 | tool_1 execute | `tool1_executeCapture` (grab still, show cue) | public/sensing.js, public/app.js |
| 3/4 | →r24 | human specify | record voice note | public/app.js |
| 4 | r13→r25 | human specify | Capture button | public/app.js |
| 5 | r24→r29 | model_4 translate | `model4_translateSpeech` | server/models.js |
| 5 | →r30*+r31 | tool_2 extract | `tool2_extractContext` | server/tools.js |
| 5 | →r32 | model_5 generate~ | `model5_generateCaption` (vision) | server/models.js |
| 5 | r15→r33 | model_3 assign | `model3_assignSoundLabels` | server/models.js |
| 5 | →r34 | tool_1 compose | `tool1_composeMoment` | server/tools.js |
| 5 | →r35+r36 | model_6 generate~ | `model6_generateEntry` | server/models.js |
| 5 | →r28_2 | tool_1 expand | `tool1_expandMemories` | server/tools.js |
| 6 | r36→r37 | human specify | record reply | public/app.js |
| 6 | r37→r38 | model_4 translate | `model4_translateSpeech` | server/models.js |
| 6 | →r35_2+r36_2 | model_6 modify~ | `model6_modifyEntry` | server/models.js |
| 6 | →(loop) | tool_1 modify | `tool1_modifyMemory` (keeps versions) | server/tools.js |
| 7 | r28*+r9→r39* | model_6 extract~ | `model6_extractThemes` | server/models.js |
| 7 | r39*→r40* | human select | theme checkboxes | public/app.js |
| 7 | →r41 | model_6 generate~ | `model6_generateStory` | server/models.js |
| 8 | r41→r42 | human specify | record spoken edit | public/app.js |
| 8 | r42→r43 | model_4 translate | `model4_translateSpeech` | server/models.js |
| 8 | →r41 | model_6 modify~ | `model6_modifyStory` | server/models.js |
| 9 | →r44 | tool_1 compose | `tool1_composeStoryPage` | server/tools.js |

## Open choices and defaults taken

* **Stack:** Node 20 + Express backend and a no-build vanilla-JS frontend (ES modules). Express is the only dependency.
* **Model provider:** a single `callModel()` in `server/llm.js` that runs `claude -p --output-format json --json-schema …`, with CLAUDECODE removed from the environment. Each model role (`model_1`…`model_7`) has its own config (model alias, system prompt).
* **Audio models:** the Claude CLI cannot take audio input.
  * **model_4 (speech → text):** the browser's Web Speech API produces a transcript hint while recording. `model4_translateSpeech` on the server is the provider-swappable function, and by default it passes that hint through. If there is no hint, the user types the text instead.
  * **model_2 and model_3:** they classify text descriptions of the audio: a recognised speech snippet plus acoustic features (RMS level, spectral centroid, band energies, zero-crossing rate) computed in the browser.
* **Persistence:** a JSON file (`data/db.json`) and media files in `data/media/`.
* **Layout:** four tabs — Setup (P1, P2), Capture (P3, P4), Journal (P5, P6), Stories (P7, P8, P9).
* **Sensing cadence:** auto-capture checks run every 20 s (configurable), with a 90 s cooldown after a capture.
