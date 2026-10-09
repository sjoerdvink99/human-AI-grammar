# NOTES — decisions the design did not determine

The design (`design.json`) gives only nine expressions. It has no goal, no system or process descriptions, no representation descriptions, no references and no images, and every identifier is opaque (`r1` … `r44`). So almost everything beyond the *structure* of the processes was my decision. The list below records each one.

## 1. Overall interpretation

| Open point | Decision |
|---|---|
| What the system is | A **context-aware life-logging journal** ("Moments"). The sensing (camera, location, two audio streams), the trigger matching, the capture → voice note → entry chain, and the story compilation point to an app that captures meaningful everyday moments and turns them into journal entries and stories. |
| How the 9 processes fit together | Four tabs. **Setup** holds P1 (triggers) and P2 (purpose and style). **Capture** holds P3 (auto) and P4 (manual). **Journal** holds the output of P5 and the P6 conversation loop. **Stories** holds P7, P8 and P9. |
| Process triggers (no descriptions) | P1 and P2 run when the user clicks. P3 runs on a timer, every 20 s by default (configurable, minimum 10 s), with a 90 s cooldown after an auto-capture and a pause while a capture is pending. P4 runs on the Capture button. P5 runs when the user saves a pending moment. P6 runs on each answer and repeats while the model returns a follow-up question. P7 runs on "Find story themes" then "Write story". P8 runs on each voice edit. P9 runs when the story page is viewed or downloaded. |

## 2. Meaning chosen for each identifier

| id | Chosen meaning |
|---|---|
| r1 | Onboarding prompt (pre-filled, editable): "Help me figure out which everyday moments I'd like my journal to capture automatically." |
| r2* | 4–6 interview questions |
| r3 | The user's answers, serialised as Q/A pairs |
| r4* / r5* | Capture triggers `{id, label, signal ∈ visual\|speech\|sound\|place, keywords[]}`. "Categorical" is read as *signal type + label*. |
| r6 | Prompt: "Help me decide what I want my personal journal to be for." |
| r7* / r8 | Candidate journal purposes, then the chosen one |
| r9 | Journal goal statement. It is used later by P7 (themes), as the design's connection requires. |
| r10* / r11 | Sample entries in different voices, then the chosen sample |
| r12 | Style guide. It is used by P5 (entry generation), P6, P7 and P8. |
| r13 | Live webcam frame. An uploaded photo is the fallback. |
| r14 / r26 | Browser geolocation `{lat, lon, accuracy}`. A manual lat/lon is the fallback. |
| r15 | A 3 s ambient audio clip plus acoustic features |
| r16 | The live speech stream (recognised text + loudness). It is used only for sensing, which matches the design, where r16 disappears after model_2. |
| r17* | Visual object/scene labels |
| r18 | Speech label from a fixed set: none, conversation, laughter, exclamation, singing, reflection, important_statement |
| r19* / r33 | Sound labels from a fixed set: quiet, speech, music, crowd, nature, traffic, kitchen, water, wind, machinery, applause, other |
| r20 | Place label: a saved-place name, "familiar place", "new place", or "unknown" |
| r21 | `{decision: capture\|skip, triggerId, matched}` |
| r22 | The captured photo (1280 px JPEG) |
| r23 | A visual cue: flash, an orange frame and an overlay saying "✨ {trigger} — Tell me about it — record a voice note →" |
| r24 | Voice note audio. It is optional; the user can save without one. |
| r25 | Capture mode: Now or 3 s timer |
| r27 | Capture timestamp. The ambient loudness is also stored. |
| r28* | Memory records `{id, moment, photo, voiceNote, ambientAudio, entry, followUp, versions[], conversation[]}` |
| r29 / r38 / r43 | Transcripts |
| r30* / r31 | Context tags `{type, value}` (weekday, part of day, season, place, coordinates, loudness, names, keywords) and a one-line context summary |
| r32 | One-sentence photo caption |
| r34 | Composed moment record |
| r35 / r36 | Journal entry and a follow-up question |
| r37 | Spoken answer |
| r39* / r40* | Story themes `{title, description, memoryIds}`, then the selected ones |
| r41 | Story `{title, story}` with `[[photo:ID]]` markers |
| r42 | Spoken edit request |
| r44 | A standalone HTML story page (text + photos). It can be downloaded with the images inlined. |

## 3. Implementation decisions

### Stack and data

* **Stack:** Node 20, with Express (the only dependency) and a vanilla-JS ES-module frontend with no build step. Tests use the built-in `node --test`.
* **Persistence:** `data/db.json` (rewritten atomically) and media files in `data/media/`. Sense frames are deleted after labelling, and only the last 50 sense results are logged.
* **Data transport:** media goes as base64 data URLs in JSON (40 MB limit).

### Model calls

* **Provider:** `callModel()` in `server/llm.js` runs `claude -p --output-format json --no-session-persistence --model <alias> --system-prompt … --json-schema …`, with CLAUDECODE removed from the environment.
  * Tools are disabled (`--tools ""`) unless images are passed. In that case only `Read` is allowed, and `--add-dir` points at the image directory.
  * The result is taken from `structured_output`; the fallback is the first JSON object in `result`.
  * Timeout: 180 s.
* **Model roles:** model_1, model_2 and model_3 use `haiku` for speed in the sensing loop. model_5, model_6 and model_7 use `sonnet`. Each role and each operation has its own system prompt.
* **Output validation:** JSON Schemas enforce enums and item counts. The server also filters triggers to valid signals and non-empty keywords, restricts speech and sound labels to their fixed sets, drops theme memory ids that do not exist, and rejects empty entries, captions and stories.
* **Prompts:** all prompts are in `server/models.js`, one function per model operation. Each prompt is built only from the representations in the preceding state. For example, the entry prompt gets the moment record, the photo, the style guide and the last 8 memories (r28*).

### Audio (where the design could not be followed literally)

The Claude CLI accepts no audio, and no local STT (whisper/ffmpeg) is installed.

* **model_4 (speech → text):** the browser's Web Speech API transcribes while the user records. The transcript is shown in an editable box so the user can review it, and is sent as `transcriptHint`. `model4_translateSpeech()` on the server is the swap point: it currently passes the hint through, and receives the stored audio path for a real STT provider.
  * **Deviation:** this model step is not done by the Claude CLI.
* **model_2 and model_3:** they classify text descriptions of the audio, not the audio itself.
  * model_2 receives the recognised speech snippet and loudness.
  * model_3 receives acoustic features computed in the browser: RMS, peak, variability, spectral centroid, low/mid/high band energy and zero-crossing rate.
  * Shortcuts that skip the model: silence (RMS < 0.005) → `quiet` with no model call, and no speech and low RMS → `none`.

### Step ordering and other choices

* **P3 ordering:** model_1, model_2 and model_3 run **concurrently** (their inputs are independent), then tool_3, then tool_1 evaluate. The design lists them in sequence.
* **P5 ordering:** model_5 and model_3 also run concurrently.
* **P5 tool_2 inputs:** tool_2 uses the place label from tool_3's logic (saved places / visited locations) to fill the place tag.
* **Trigger matching (tool_1 evaluate):** the first trigger, in user order, whose keywords match an observed label of the same signal. Matching is case-insensitive and allows substrings and plurals.
* **Versioning:**
  * Every entry revision (P6) is kept in `versions[]` and can be restored. The Q/A conversation is kept too.
  * Story edits (P8) are kept in `versions[]` and listed, but cannot be restored in the UI.
  * When the model returns an empty follow-up, the P6 loop stops ("No open question").
* **Story page (P9):** photos are placed at `[[photo:ID]]` markers. Photos from the selected themes that the story did not place go into a gallery at the end.

### Layout and styling

* Warm paper palette (accent #c2552d, teal #2d6a6a), Georgia serif for entries and stories, system sans for the UI.
* Two-column cards; the list + detail layout is used for Journal and Stories.
* Colour-coded signal badges on trigger chips.
* Loading states use a spinner and step text; errors appear as toasts and restore the previous view.
* Optional extras that are not steps in the design:
  * delete memory or story
  * edit the goal or style guide directly
  * "Add to existing" triggers
  * a "Saved places" editor that feeds tool_3
  * a location fallback
  * uploading a photo instead of using the webcam
  * Discard for a pending capture

### Verification

* `npm test` runs tool unit tests and an API walkthrough of all 9 processes with mocked models.
* I also exercised every process against the real Claude CLI, and in Chromium with a fake camera and microphone (`scripts/ui-walkthrough.mjs`).
* All transformations were reachable, and there were no console errors.
* Live Web Speech recognition could not be exercised headlessly; I typed the transcripts instead.

## 4. Did the design remind me of a published system?

Not of one system I can name with confidence. The opaque identifiers left only the structure to go on, and that structure (sensor-triggered capture → voice note → generated entry → reflective follow-up questions → stories from memories) resembled two families of work I know:

* **Lifelogging cameras such as Microsoft Research's SenseCam**: automatic photo capture triggered by sensor changes.
* **Recent LLM-based, context-aware journaling and memory-augmentation research**, such as MindScape (LLM journaling prompts informed by passive smartphone sensing) and memory-assistant prototypes from the wearable / augmented-memory community.

Choices that came from that background knowledge rather than from the design:

* **Framing the whole system as a personal journal.** The design never says "journal", "memory" or "story". Calling r35 a *journal entry*, r41 a *story*, r9 a *journal purpose/goal* and r12 a *writing style guide* comes from familiarity with AI-journaling systems.
* **Reading r36 as a reflective follow-up question** that deepens the entry. The structure strongly suggests it (an instruction followed by a spoken answer, in a loop), but the "ask about feelings, who, why it mattered" wording of the prompt comes from reflective-journaling work.
* **Reading the P3 sensing channels** as camera frame / GPS / ambient sound / the wearer's speech, **r23 as a "record a voice note" cue**, and **r20 as a "new place / familiar place" label**. These come from the lifelogging tradition, where novelty of place and social or acoustic events trigger capture.
* **Reading r39 as story themes that group memories**, and **r44 as an illustrated story page / scrapbook**.

The rest is constrained by the grammar itself: the step order, which representations each model sees, the fixed label vocabularies being categorical, and the loops in P6 and P8. I did not look up any system, online or on disk.
