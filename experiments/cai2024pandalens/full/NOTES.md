# NOTES — decisions the design did not determine

## Platform and stack
- **No glasses hardware** → browser simulation. Webcam (or an uploaded video file) = fpv; mouse pointer over the video = gaze; microphone = speech + ambient audio; translucent overlay card in the bottom right of the video = glasses display; on-screen buttons + `C`/`Esc` keys = ring mouse.
- Node 20 + Express backend; vanilla ES-module frontend with no build step; `docx` for the Word export. No other runtime libraries.
- Persistence: one JSON file (`data/state.json`) plus JPEGs in `data/photos/`. Single user, no accounts.
- Layout: three tabs (Before / On / After the trip). Before and After use two-column cards; On-trip has the video at the left, the moment list at the right, and a row of signal readouts under the video. Neutral light theme with a mint-green HUD.

## Model provider and actor mapping
- All model steps go through `callModel()` (`server/model.js`), which runs `claude -p --output-format json --json-schema <schema> --append-system-prompt <role>` with `CLAUDECODE` removed. Images are passed as file paths and read with the CLI's `Read` tool (`--tools Read`, `--add-dir data`). Each call is validated and retried once with the validation error appended.
- CLI model per actor: `haiku` for model_1, model_2, model_3, model_5 and tool_2; `sonnet` for model_6 and model_7. Both can be changed with environment variables.
- **model_1 (object detection)**: a vision LLM call returning labels from a fixed 60-class vocabulary plus normalized bounding boxes. Labels outside the vocabulary are dropped.
- **model_2 (speech emotion)**: Claude cannot hear audio. The browser computes prosody (autocorrelation pitch mean and std, RMS, voiced fraction), and Claude classifies those features plus recent un-addressed speech into 8 emotions (enum). If there was no voice activity, the result is `neutral` without a call.
- **model_3 (audio classification)**: the browser computes ambient features (RMS, ZCR, spectral centroid, low/mid/high band energy, spectral flux, onset rate, voiced fraction), and Claude maps them to a fixed 21-class sound vocabulary. Process 3 returns 1–3 types; process 5 returns the single dominant category from the snapshot taken at capture time.
- **model_4 (speech recognition)**: the browser's Web Speech API (continuous, interim results), because the Claude CLI cannot transcribe audio. This is the one model step that does not go through `callModel`. A text field acts as a typed fallback. Speech heard while no invitation or question is open is stored as ambient speech for model_2. An utterance ends after 1.8 s of silence.
- **tool_2 (image labeling + OCR API)**: implemented with `callModel` (a vision call returning labels with scores and verbatim text) as a stand-in for a cloud vision API, because no OCR or labeling library or API key was available.
- **tool_3 (frame comparison)**: a 32×18 grayscale thumbnail compared with the previous one. The difference is max(mean absolute difference, 16-bin histogram distance), and the threshold is 0.12.
- **tool_1 evaluate (interest rule)**: +2 if a detected object in the interest categories lies under the gaze, else +1 if any interest object is visible; +1 for an interest sound; +1 for a happy, excited or surprised emotion; +0.5 for a scene transition. Capture when score ≥ 2 and more than 30 s have passed since the last capture.

## Interaction details
- AI detection runs every 12 s (adjustable, can be turned off), one request at a time, and only when no invitation or dialogue is active. model_1, model_2 and model_3 run concurrently because each depends only on its own inputs.
- The AI-initiated photo is the frame that was analyzed. The invitation fades after 9 s of silence and the photo is deleted. Any speech during the invitation counts as the confirming comment.
- Manual capture: the invitation stays until the user speaks, retakes (pressing Capture again overwrites the same photo id), or dismisses. A manual photo with no comment is never saved, because process 5 starts only after a comment. Capturing during an AI invitation replaces the AI photo.
- Dialogue (process 6): a question waits 20 s for an answer; silence ends the dialogue. The server enforces at most 2 questions per moment, whatever the model returns. Earlier summaries are kept in `summaryHistory`. The model_6 modify prompt also receives the question that was asked, for context.
- Process 5's model_6 prompt includes the last 5 moment summaries (moment_records_1 is in its state), to avoid repeating questions.
- Location: browser geolocation if it is allowed, plus an optional free-text "Place" label. Timestamp: the moment of capture.
- Setup: the questionnaire has 5 questions; interest options are 6–12 objects and 3–6 sounds, validated against the vocabularies. All chips start unselected. There are 4 writing samples, all about the same scene (a bakery in an old town), and 4 question styles, each illustrated with questions about a street musician. Choosing a writing sample immediately triggers both the translation and the question-example generation. The personalized instructions are shown read-only.
- Blog: moment options are checkboxes with thumbnails, all checked by default. The blog is a title plus plain paragraphs. The revision loop keeps every version, with the revision request shown as the version label; you can view any version and restore it. Export is enabled only after Accept, and editing after Accept clears the acceptance.
- Word document: title, narrative paragraphs, a "Photos" section with the selected photos and their captions, a page break, then a "Moment log" of all moments with time, place, thumbnail, summary, comment and Q/A pairs.
- Generative steps show a spinner and inline errors. You regenerate by pressing the generating button again; questions also have a "Regenerate" button.
- Extras not in the design: a "delete moment" button, "Reset all data", and on-screen readouts of detections and signals (detection boxes on the video, a chip per signal), so the process 3 pipeline is visible in the simulation.

## Prompts
Prompts live next to each function in `server/processes/*.js`. Each one names its actor ("You are model_6, …"), is built from the representations in the step's preceding state, and requests JSON that matches a schema. Key wording choices: summaries are written in the first person and must not invent facts; questions are at most 15 words; the blog must use only the selected moments and the traveller's own words; revisions must keep everything except what was asked.

## Verification
- `npm test` covers tool_3 and the tool_1 interest rule (3 tests, all passing).
- A scripted end-to-end API run covered every process 1–9 against the real CLI. Dialogue stopped at 2 questions, and the .docx export was produced (≈100 KB).
- A headless Chromium run with a fake camera and mic covered manual capture → typed comment → saved moment → follow-up question shown on the HUD, with no console errors.
- Not verified: real speech recognition (headless Chrome has none) and a real AI-initiated capture in the browser. The analyze endpoint itself was exercised in the API run.

## Did the design remind me of a published system?
In general terms, yes: it resembles HCI research prototypes that use smart glasses or wearable cameras for lifelogging, memory capture and travel journaling, where an LLM asks follow-up questions and writes up the results. I cannot name one specific published system with confidence, so I did not model the implementation on any recalled paper. All choices above come from the design text and from engineering defaults. Examples of the latter: the fixed vocabularies, the additive interest score, the 2-question cap enforced in code (the cap itself comes from the design's description), and the docx layout.
