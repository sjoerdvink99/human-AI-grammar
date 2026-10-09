# NOTES — decisions the design did not determine

The design has three processes, typed representations, actors, and how the processes connect. It has **no** goal,
description, representation texts, process descriptions, references, or images. All identifiers are opaque (`r1`…`r24`).
Everything below was chosen by me.

## Interpretation of the whole system
- **Purpose.** The design gives none. I read it as a voice-based tutor for visual inspection:
  - People annotate regions on example images.
  - A detector learns from those annotations and highlights regions on a new image.
  - A spoken dialogue helps a learner examine those regions.
  - A summary then picks the next image.
- **Demo domain.** I generate synthetic "leaf-spot" images (green leaves with brown lesions and yellow halos) in the browser, because no data was supplied. Users can also upload their own images.
- **Representation contents.** Each was inferred from its role, medium, and position in the flow:

| id | chosen contents |
|---|---|
| r1 | image collection (id, name, data URL, size) plus a user-editable collection name |
| r2 | rectangle annotations, normalized 0–1 coordinates. The design says `artifact spatial` without a `*`. I store it as one list for the whole collection. |
| r3 | per-patch feature vectors from annotated images, each labeled inside or outside a box (≥50% overlap) |
| r4 | logistic-regression detector: weights, normalization, threshold 0.7, training metrics |
| r5 | the image being studied |
| r6 | per-patch features of r5, each scored by r4 |
| r7 | connected regions of patches above the threshold: bounding box, area, confidence, and a position word ("upper left") |
| r8 | PNG overlay: dimmed image, a heat tint for each patch, numbered cyan boxes |
| r9 / r12 / r18 / r21 | prompt records `{step, system, task, context}` |
| r10 | spoken introduction of the image and its regions |
| r13 | the first question to the learner |
| r19 | feedback on the last answer plus a new question |
| r22 | JSON `{summary, nextImageId, reason}` |
| r11 / r14 / r20 / r23 | WAV speech files |
| r15 | the learner's recorded voice |
| r16 | its transcript |
| r17 | dialogue transcript, a list of turns (`speaker`, `text`, `source`) |
| r24 | the next image picked from r1 |

- **tool_1 vs tool_2.** I treated tool_1 as the "learning pipeline" (feature extraction and training) and tool_2 as the "application glue" (selection, region extraction, rendering, prompt composition). Both are plain TypeScript in the browser.
- **model_1 / model_2 / model_3.**
  - model_1 is the text generator: the Claude CLI behind `callModel` in `server/model.ts`.
  - model_2 is text-to-speech: macOS `say` → `afconvert` WAV, behind `synthesizeSpeech`. If that fails, the app falls back to browser `speechSynthesis`, and that turn has no stored audio.
  - model_3 is speech-to-text: the browser Web Speech API. Claude cannot take audio input here, and no local speech recognizer such as Whisper was installed.
- **Grammar deviation in r17.** In the design, the state that composes r17 holds only r16 + r5 + r8; the tutor's question (r13 / r19) is not carried forward. If the transcript held only the learner's answers, the follow-up model could not know which question was answered. So `appendTurns` also records the tutor utterance that was just answered. This is the only place where I used a representation that is not in the preceding state.
- **Model prompts are built strictly from the preceding state otherwise.** For example, r12 (the question prompt) is built from r5 + r8 only, not from r10. As a result, the opening question may repeat a bit of the introduction.
- **Triggers.** The processes have no descriptions, so I chose explicit buttons:
  - "Train & detect" runs process 1.
  - "Start tutoring" runs the opening of process 2.
  - "Record / Stop / Send answer" runs one loop round.
  - "End round & summarize" runs process 3. It is enabled only after at least one answer.
  - "Study next image" goes back to process 1 with r24.
- **Loop end.** The design's loop has no stop condition. The learner ends it manually.
- **Process 1 re-run.** Process 1 restarts from r1 + r2, so "Study next image" retrains the detector (it is fast) and then shows r24 as r5.
- **Selection rules.**
  - tool_2 select in process 1 picks r24 if one is given. Otherwise it picks the first image that is unannotated and unstudied, then the first unannotated image, then the first image.
  - In process 3, the model's `nextImageId` is checked against r1 and must not be the current image. If it fails, the process-1 rule is used.

## Model prompts
- **System prompt (model_1).** The model is a patient spoken tutor. It sees only metadata and detected regions, never pixels, and must not invent visual details. Its output is read aloud, so: no markdown, and regions are called "region one".
- **Task prompts.**
  - r9: introduce the image in 3–4 sentences with no question.
  - r12: ask exactly one open question.
  - r18: give feedback on the latest answer, then one new question, at most 4 sentences.
  - r21: return a JSON summary with the next image and a reason.
- **Context.** Each prompt carries its context as pretty-printed JSON.
- **Model choice.** The CLI runs with `--model sonnet` (overridable with `CLAUDE_MODEL`), from the OS temp directory, with `CLAUDECODE` removed.
- **Error handling.** A failed call is retried once. JSON is extracted from the reply even if it is wrapped in a code fence. Markdown symbols are stripped before speaking. If r22 has no summary, it is rejected.
- **Images are not sent to the model.** The design routes the visuals through instruction *records* (r9, r12, r18, r21), so the model receives only the structured description.

## Detector and data
- **Features.** Images are resized to 256 px wide and split into 8×8 patches. Each patch has 9 features: mean RGB, luma standard deviation, saturation, hue as cos/sin weighted by saturation, edge energy, and greenness.
- **Training.** Class-weighted logistic regression, 400 epochs of full-batch gradient descent, L2 regularization of 1e-3.
- **Regions.** Patches with p ≥ 0.7 are grouped with 4-connectivity; groups smaller than 3 patches are dropped.
- **Overlay.** Rendered at up to 768 px wide.
- **Demo set.** 10 images from a seeded generator. The first 5 are annotated with boxes 1.05× the lesion radius.

## UI, layout, styling
- **Layout.** Three columns:
  - Left: collection thumbnails, upload and demo buttons, annotation editor.
  - Middle: detector pipeline, r4 card, image with an overlay toggle, regions table with confidence bars, earlier images.
  - Right: voice tutor chat, answer controls, summary.
  - It stacks to a single column below 1000 px.
- **Annotation.** Drag to draw a box; × removes it. Badges on thumbnails show box count, studied, and next.
- **Step log.** Each process lists every transformation with its grammar label and a running/done/error status, so each design step is visible.
- **Chat bubbles.** Each bubble shows its representation ids, such as `r19_2 / r20_2` and `r15_1 → r16_1`. Tutor bubbles have audio players or a "speak again" link. Learner bubbles keep their recorded audio, so every version of r15 / r16 stays available.
- **Answers.** The transcript is shown in an editable text field before sending, which gives human review of model_3's output. Typing works without a microphone.
- **History.** Earlier rounds stay in the chat. Finished images go to a collapsible "Earlier images" list with their overlay, summary, and transcript.
- **Style.** A system font, a neutral gray-and-white palette, blue for primary actions, orange for the heat overlay, and cyan for region boxes.
- **No persistence.** State lives only in memory.

## Libraries and stack
- Frontend: Vite + React 18 + TypeScript. Backend: Express 5 run by tsx. Tests: Vitest. End-to-end check: Playwright (dev only).
- I avoided image-processing and ML libraries; the canvas API and hand-written logistic regression cover it.

## Verification done
- `tsc -b` passes, Vitest passes 8 tests, and `vite build` succeeds.
- A headless Playwright walkthrough (`scripts/walkthrough.mjs`) ran on the production build:
  - process 1 (training and detection on leaf_06)
  - process 2 (introduction, question, a fake-microphone recording, two answer rounds of the loop)
  - process 3 (summary and next-image choice of leaf_07)
  - the return to process 1 on leaf_07
  - It finished with no page errors.
- Live speech recognition with a real microphone was **not** tested. Headless Chromium has no recognizer, so typed transcripts were used.

## Did the design remind me of a specific published system?
Not with confidence. The structure resembles two broad families I know:
- voice-based image exploration tools for blind and low-vision users, where a detector finds regions and a speech dialogue describes them
- AI tutors for visual diagnosis, such as pathology or radiology training, where a model highlights regions and a tutor questions the learner

I could not tie it to one specific paper, and I did not try to reproduce any. Choices partly shaped by this general knowledge rather than by the design:
- framing the dialogue as **tutoring** with feedback and questions
- the "next image" recommendation as a **curriculum** step
- the leaf-lesion demo domain, which is a generic "find abnormal regions" stand-in

The use of speech, the detector training on annotated regions, the overlay, and the loop all come directly from the design's media, operations, and structure.
