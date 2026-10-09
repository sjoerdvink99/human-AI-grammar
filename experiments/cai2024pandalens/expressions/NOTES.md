# NOTES — decisions the design did not determine

The design gives only the nine expressions. It has no goal, no description, no representation descriptions, no references and no images. Everything below was my choice.

## Interpretation

- **Purpose.** I read it as a travel journal for a wearable (smart-glasses style) device. The clues are the identifiers `fpv`, `gaze`, `ambient_audio`, `speech`, `location`, `moment_records`, `blog` and `travel_document`. App name: "Wayfarer".
- **Simulated wearable.** It is a web app, so the sensors are stand-ins:
  - first-person view (fpv): webcam, or a looping video file
  - gaze: pointer position over the viewfinder, with a dwell timer that resets when the pointer moves more than 8% of the view
  - ambient_audio and speech: the microphone
  - location: `navigator.geolocation`
- **ambient_audio.** It is a numeric summary of the microphone, computed with the Web Audio API every 200 ms: loudness mean, peak and spread, spectral centroid, low/mid/high band shares, zero-crossing rate, and the share of frames above a noise floor. The 10 s before a capture are stored with the moment; no raw ambient recording is kept.
- **speech.** Final speech-recognition results heard in the last 20 s, plus mean loudness.
- **Process order and triggers.** Processes 1 and 2 are the Setup tab.
  - Process 3 runs a sensing round every 20 s while "Auto capture" is on, with "Check now" for an immediate round. After an auto capture there is a 60 s cooldown. Auto capture is disabled until interest categories exist.
  - Process 4 is triggered by the 📸 button, the space bar, or a spoken command matching "take a photo / capture / snap".
  - Process 5 starts automatically when a comment is saved, or when the invitation is dismissed or ignored.
  - Process 6 is on each Journal card.
  - Processes 7, 8 and 9 are the Blog tab.
- **comment_invitation (instruction visual).** An overlay over the photo: a pulsing red microphone and "Want to say something about it?", with Record, Save without comment and Discard. If ignored for 30 s it saves the moment without a comment. "Discard" is an extra escape hatch the design does not have.
- **Process 6 loop.** The loop ends when:
  - the user clicks "No more questions for this moment", or
  - model_6 returns an empty question. The prompt allows this when the moment is well covered.

  Earlier summaries are kept in `summaryHistory`, along with every Q/A pair and its audio. New questions can be read aloud with speechSynthesis (🔊). Asking aloud is my addition; the design only has question as text.
- **Process 8 loop.** Every blog version is kept with the revision request that produced it. A dropdown shows each version, and "Restore this version" makes it current. Revision audio is saved to `data/audio`.
- **selected_moments.** model_6's options are pre-ticked; the user unticks or ticks them. Selection is only allowed from the offered options, and enforced on the server.
- **moment_options.** One option per moment, at most 10: a moment id and one sentence on what it adds to the story. The ids are constrained by an enum in the schema and validated afterwards.
- **detected_objects.** Each object is `{name, matchesInterest, atGaze}`. `matchesInterest` is restricted to the user's interest categories, both by a schema enum and by a server filter.
- **tool_1 evaluate.** A deterministic score:
  - +2 an object matches an interest
  - +1 that object is at the gaze point
  - +1 gaze dwell of at least 1.5 s
  - +1 positive or excited emotion (happy, excited, surprised, curious)
  - +1 notable sound (music, birds, water, animals, bells, crowd, nature)
  - +1 new scene

  The result is "interesting" when the score is at least 3 *and* there is a visual reason (an interest match or a gaze dwell).
- **tool_3 scene transition.** Compares a 64-bin RGB histogram and an 8×6 grayscale thumbnail with the previous sensing round. Thresholds: histogram distance 0.35, mean thumbnail difference 0.15.
- **Fixed sets.**
  - Emotions: none, neutral, happy, excited, surprised, curious, calm, negative.
  - Audio types: silence, speech, music, traffic, crowd, nature, birds, water, wind, animals, bells, machinery, indoor_ambience, other.
- **moment_context.** Time text, lat/lon, voice transcript, top 10 labels, OCR text, caption and ambient category.
- **MomentRecord.** The context, plus photo URL, voice-comment URL, ambient features, trigger, current summary/question, summary history and Q/A list.
- **blog.** Markdown with a `# ` title. Photos are placed as `![caption](moment:ID)`. References to unselected moments are stripped, both in the editor preview and in the export. Raw HTML from the model is escaped.
- **travel_document (multimodal).** A self-contained HTML file. It holds the rendered blog with photos inlined as data URIs, and a "Moments" appendix of the selected moments: photo, time, OpenStreetMap link and summary. It can be opened in a tab or downloaded.

## Model steps (provider: Claude Code CLI behind `callModel` in server/llm.ts)

- **CLI call.** `claude -p --output-format json --json-schema … --system-prompt … --no-session-persistence --strict-mcp-config --disable-slash-commands`, started with `CLAUDECODE` removed. The prompt is sent on stdin.
  - Images: the CLI is given only the `Read` tool and `--add-dir` for the image's folder, and the prompt asks it to read the file.
  - Text-only calls get `--tools ""`.
  - Output is read from `structured_output`; if that is missing, the first JSON object found in `result` is used.
- **Model per role**, configurable through `MODEL_<ROLE>` or `MODEL_ALL`:
  - haiku for model_1, model_2, model_3 and tool_2 (fast classifiers)
  - sonnet for model_5, model_6 and model_7 (writing)
- **model_4 (speech → text).** Claude cannot take audio, so this is the browser's Web Speech API (`Model4Translate`). This is the one model step that does not go through `callModel`. Where recognition is unavailable or returns nothing, the user types what they said. I added that fallback so the app works without Chrome or a microphone.
- **model_2 and model_3 on audio.** Claude gets text instead of sound: model_2 gets the transcript and loudness, model_3 gets the numeric acoustic features. A real system would use a speech-emotion model and an audio-event classifier.
- **tool_2 (photo labels + OCR).** The design calls this a tool. No vision API or OCR engine is installed and none can be called without a key, so it is a Claude vision call with a strict schema and a literal "act as a label/OCR service" system prompt. It is behind `tool2ExtractPhotoLabels`, so a real service can replace it.
- **Concurrency.** model_1, model_2 and model_3 in process 3 run concurrently, because their inputs are disjoint. In process 5, model_5 and model_3 also run concurrently.
- **Prompts.** One prompt per operation, written inline next to each function in `server/processes/*.ts`. Each is built only from the representations in the preceding state, plus fixed task instructions:
  - **Interest questions:** 4 questions specific to the travel preferences.
  - **Interest options:** 10 lowercase, visually recognisable categories of 1–3 words.
  - **Writing examples:** 3 paragraphs of 60–90 words about the same invented scene (arriving at a morning market), in different styles.
  - **Writing style:** a guide of 4–6 bullets.
  - **Question examples:** 3 questions about an invented street-musician photo, in different questioning styles.
  - **Question style:** a guide of 3–5 bullets.
  - **Moment summary:** 2–3 sentences in first person, using facts only.
  - **Moment question:** 25 words at most, about what the photo and comment cannot tell.
  - **Blog:** 300–700 words in Markdown with photo placeholders.
  - **Revision:** "change only what is asked".
- **Fallback styles.** If setup was skipped, process 5 and process 7 use a default question style and writing style (`DEFAULT_QUESTION_STYLE`, `DEFAULT_WRITING_STYLE`). This is my addition; the app nudges users to finish Setup first.
- **Validation.** Every model output has a JSON schema, with enums for categorical outputs and min/max counts for lists. After the call I also:
  - trim and dedupe items
  - filter to allowed values
  - reject empty outputs, which surface as errors next to the step that failed
- **Generative steps (`~`).** Each button shows a loading label while it runs. Every generative step can be re-run ("Ask new questions", "Suggest again", "New examples", "Write a new blog"). A re-run clears the steps that depend on it.

## Stack, data and UI

- **Stack.** Node 20 + Express 5 server run with `tsx`, Vite + React 19 + TypeScript frontend, `marked` for Markdown, vitest tests and `tsc --noEmit`. No CSS framework.
- **Persistence.** JSON files in `data/`: `profile.json`, `moments.json` and `blog.json`, plus `photos/` and `audio/` (webm/m4a). Moments that are still in process 5 are held in server memory and polled every 2 s. They only become records at `tool_1 expand`.
- **Layout.** A top bar with four tabs: Setup, Capture, Journal, Blog.
  - Journal shows badges for moments still processing and for open questions.
  - Setup has two columns (Interests | Writing style), each with progressive steps.
  - Capture has a large dark viewfinder with a HUD (auto status, countdown, microphone level), a gaze ring that turns teal on dwell, and live captions of what was heard. A side panel shows the last sensing result (objects, with matches highlighted and 👁 for gazed objects; emotion; sounds; scene; score and reasons) and a history list.
  - Journal is a list of cards: photo, time, location link, ambient sound, summary, Q/A thread and a highlighted current question with voice answer, plus collapsible details (caption, comment audio, labels with scores, OCR).
  - Blog has a left column of suggested moments with thumbnails and checkboxes, and a right column with the version dropdown, export buttons, the rendered blog in a serif font, and a voice revision box.
- **Look.** Warm off-white background, teal accent and red for recording.
- **Behaviour.** The Capture tab stays mounted while you switch tabs, so the camera keeps running. You can delete moments; deletion is not in the design.

## Verification done

- `npm run typecheck` and `npm test` pass (10 tests on tool_3, tool_1 evaluate/compose and the blog checks). `npm run build` succeeds.
- Every process was walked through against a running server with real Claude CLI calls:
  - **P1:** questions, options and categories. "bogus" was filtered out.
  - **P2:** examples, style, question examples and question style.
  - **P3:** a synthetic tile-and-bakery image gave interest matches → "interesting", score 6, in about 4 s.
  - **P5:** labels, OCR "PASTELARIA NATA", caption, ambient "crowd", summary and question.
  - **P6:** an answer produced an updated summary, a next question and kept the history.
  - **P7:** options, then the blog.
  - **P8:** a revision produced v2.
  - **P9:** the HTML document with 2 inlined photos.
- A headless Chromium run with a fake camera and microphone reached every tab: camera start, manual capture, invitation, typed comment, save, Journal processing, and the Blog view. There were no console errors.
- **Not tested automatically:**
  - real speech recognition, so the spoken capture command and spoken answers have not been run
  - an auto capture triggered from the live camera loop. The sensing endpoint and the evaluation were tested separately.

## Did the design remind me of a published system?

Yes, of a genre, but not of one specific paper I could name with confidence. The design combines:

- passive capture on smart glasses or a wearable, driven by gaze, detected objects, speech emotion, ambient sound and scene changes
- spoken comments, with follow-up questions in a personalised style to enrich each moment
- a personalised travel blog / travel document at the end

That resembles recent HCI research on LLM-assisted, wearable travel journaling and lifelogging, and earlier lifelogging work such as SenseCam-style auto capture. I do not recall a specific system with this exact pipeline, so I did not reproduce any particular one.

Choices that came from general knowledge of such pipelines rather than from the design:

- **Model kinds.** model_1 as an object detector, model_2 as speech-emotion recognition, model_3 as an audio-event / acoustic-scene classifier (YAMNet-like, hence the fixed set of audio types), model_4 as speech-to-text, and model_5 as an image captioner. The design only gives actor numbers and operations.
- **tool_2 as a cloud-vision-style service.** It returns labels with confidence scores plus OCR text, as Google Cloud Vision does; that is where `{description, score}` and `ocrText` come from.
- **The interest heuristic.** Gaze dwell, interest match, positive affect, notable sound and scene change are the cues typical of "interestingness" detection in lifelogging. The weights and thresholds are my own.
- **The cooldown and periodic sampling.** These are common in auto-capture devices.
