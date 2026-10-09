# NOTES — decisions the design did not determine

`design.json` gives only the structure of one process. It has no goal, no description, no representation descriptions, no references and no images, and the identifiers are opaque (`r1`…`r17`). So **what the system is about** was the biggest undetermined decision. Everything below follows from it.

## Interpretation of the process

- **Domain.** The inputs are a visual, an audio clip, a collection of spatial items and a collection of records. Later the process has retrieval (numeric → match against records), a plan with a selected part, spoken output (language → audio), a rendered visual, a human *act* and a model evaluation that loops back. I read this as a **situated, camera-and-voice task guide**: perceive the scene, interpret a spoken and pointed request, retrieve procedure knowledge, plan, instruct one step, watch the person do it, judge it, repeat.
- r1 = camera frame; r2 = microphone clip; r3* = pointing positions (clicks on the frame); r4* = knowledge-base records (procedures, safety, troubleshooting).
- r5* = detected objects with bounding boxes. r6 = transcript (tool_1 is deterministic, so I used the browser's speech recogniser as a "tool"). r7 = the object being pointed at, chosen geometrically.
- r8 = a structured intent record (goal, question, referent, task type, keywords, context).
- r9 = a numeric query vector. Because every model step has to go through the Claude CLI and Claude can't produce dense embeddings, **model_3 assigns weights 0–1 over a fixed vocabulary** taken from the top TF‑IDF terms of r4 (a learned sparse encoding). tool_3 then takes the cosine similarity against each record's TF‑IDF vector and keeps the top 3 above 0.05.
- r10 = retrieved records with scores. r11 = a plan (goal, steps with status, sources). r12 = the current step. r13 = 1–3 spoken sentences. r14 = synthesised audio.
- r15 = an **instruction card image**. I first planned an overlay on the camera frame, but r1 is not in the state before tool_4, so the card is rendered only from r11/r12/r13.
- r16 (multimodal) = a photo of the result plus an optional text note. r17 = a verdict `{success, confidence, observed, feedback}`.
- **The loop.** `[model_2 modify]~` ends in the start state with the same identifiers. I made it produce an updated plan (step statuses done/retry, steps adjusted) plus a one-sentence progress summary. That output is kept in the client as "carried" state and shown above the capture panel. In the next round it is passed into `[model_2 compose]` as "progress from earlier rounds". **This is a small addition to compose's input that the design doesn't show.** Without it the loop would forget all progress. The loop stops when modify reports `finished` and every step is done/skipped, or when the user presses "Forget progress".
- r2 audio is in the state for model_1 but Claude can't hear audio, so model_1 only gets the clip's duration. The speech content reaches the model through r6.

## Triggers and interaction

- Steps 1–11 run automatically, in order, when the user presses **Guide me**. That button is enabled once there is a frame and either a recording or typed text.
- Speech plays automatically when the card is ready. "Play again" replays it.
- Step 12 (`human act`): the user captures a result photo (webcam or upload), optionally adds a note, and presses **I did it — check**. Steps 13–14 then run automatically.
- After step 14 the round is archived in "Earlier rounds" (frame, card, attempt, verdict) and the UI returns to capture.
- `~` handling: each step shows a spinner while running and its output in the Process timeline. Generative steps 4/7/9 have **↻ regenerate**, which reruns from that step to step 11. A failed step shows the error and a **retry** link. Every model output is validated with zod. On a validation failure the provider asks the model once more with the error, then gives up.
- Constraints enforced in code, not only in prompts: boxes are clamped to the frame and tiny boxes dropped; the r9 vector is limited to the fixed vocabulary; plan step ids are deduplicated and sources must exist in r10; the selected step must exist in the plan (otherwise the first open step); after modify no step stays "current", and "finished" also requires all steps to be done.
- Pointing: clicking on the captured frame adds a numbered point. The **latest** point is the one resolved. A point inside boxes selects the smallest enclosing box; otherwise the nearest centre within 0.25 (normalised units).
- Changing any input (frame, points, recording, text) clears all downstream outputs.

## Model prompts and roles

- model_1 (object detector), model_2 (task guide, used for extract/compose/select/generate/evaluate/modify) and model_3 (query encoder) each have their own system prompt (`server/models.ts`). Each operation has its own user prompt (`server/steps.ts`). Every prompt asks for strict JSON with an explicit shape.
- Images reach the CLI as temporary files, which Claude opens with the Read tool (`--tools Read --allowedTools Read --add-dir <tmp>`). The CLI runs with `--setting-sources ""`, `--no-session-persistence` and a custom `--system-prompt`, from a temporary working directory.
- model_4 (speech synthesis) can't be Claude. It uses macOS `say` (WAV, 22 kHz) behind `synthesizeSpeech()`. Where that's unavailable the client falls back to `speechSynthesis`.
- Model: the CLI default, overridable with `CLAUDE_MODEL`. A full round takes about 90 s with the default model, so a faster model (e.g. `CLAUDE_MODEL=sonnet` or `haiku`) makes it more usable.

## Data formats

- Coordinates for points and boxes are normalised 0–1, origin top-left.
- Frames are JPEG data URLs, longest side 1024 px, quality 0.85. The card is a 960×600 PNG.
- The knowledge base is a JSON array of `{id, title, kind: procedure|fact|safety|troubleshooting, text, steps[]}` in `data/knowledge.json`, seeded with 7 household examples (espresso descaling and safety, bike flat and chain, repotting, router, smoke alarm). It is editable as JSON in the side panel; ids are validated as unique.
- Tokenizer: lowercase, alphanumeric, a stop-word list, minimal plural stemming. The vocabulary has 80 terms.
- No database and no persistence of rounds, which are kept in browser memory.

## Stack, layout and styling

- Vite + React 19 + TypeScript client; Express 5 server run with tsx; zod for validation; vitest for unit tests (geometry, retrieval, JSON extraction, plan normalisation).
- Layout: a two-column grid. The main workspace on the left shows either the Capture panel (frame with point markers, detected boxes and the highlighted referent, plus a voice panel) or the Act panel (instruction card, audio, plan checklist, attempt capture and verdict). On the right is a sticky "Process" timeline listing all 14 steps by their design names, each with its output (chips, transcript, intent fields, bar charts for r9 and r10, plan, quote, audio, card thumbnail, verdict), followed by the knowledge-base editor and the round history. A "Continuing task" banner shows the carried plan and the last verdict.
- Styling: dark theme, amber accent for the current step and selection, green for done, red for retry or failure. System fonts. A single breakpoint at 1000 px stacks the columns.
- Media: getUserMedia for camera and microphone, MediaRecorder for r2, image upload as a fallback for the camera, and a textarea as a fallback for speech.

## Verification

- `npm run typecheck`, `npm test` (9 tests) and `npm run build` all pass.
- I ran an end-to-end smoke test of all 10 server endpoints against the real Claude CLI with a test photo. I also drove the full UI loop once with Playwright (headless Chromium, fake media devices, upload and typed fallbacks): capture, point, Guide me, card and speech, attempt, evaluate, modify, back to capture in round 2. Every transformation ran. In a real browser the live webcam, microphone recording and Chrome speech recognition were not exercised, because headless mode has no real devices or recogniser.

## Did the design remind me of a published system?

No single system for certain. The overall shape (egocentric camera and speech, pointing or gaze as a selector, retrieval from task knowledge, step-by-step guidance spoken and shown on a visual, the person performing the step, a model checking the attempt and looping) is close to recent **AR/LLM task-assistance research prototypes**: LLM-based "proactive" cooking or repair assistants on head-mounted displays, such as work in the line of *ARGUS* / *Satori*-style AR task guidance and "vision-language assistants that check task steps". I could not tie it to one specific paper with confidence, and I didn't look anything up.

Choices that came from that general knowledge rather than from the design:

- Reading the whole process as **physical task guidance** (procedures, a current step, checking whether a step was done). The design only gives roles and media.
- Treating r3* as **pointing positions** and tool_2 as resolving a deictic reference ("this") to a detected object.
- Treating r4* as a **procedure/manual knowledge base**, and the seed content (household repair and maintenance procedures with a safety record).
- Making r15 an **instruction card with a progress rail**, a common pattern in AR guidance UIs (adapted because r1 isn't available at that step).
- Giving the verdict a "Done when / expected outcome" criterion, which is also why plan steps carry an `expectedOutcome` field the evaluator checks against.

Choices driven by the experiment's constraints rather than either source: the vocabulary-weight "embedding" for model_3, the browser speech recogniser for tool_1, and macOS `say` for model_4.
