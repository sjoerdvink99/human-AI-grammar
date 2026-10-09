# Implementation notes

Decisions the design did not determine, and what I chose.

## Platform and stack
- **The wearable becomes a web page.** Webcam stands in for the wearable camera, the browser microphone for the mic, and one full-width button (plus Space/Enter anywhere on the page) for the single-click interface. A phone browser with the rear camera (`facingMode: environment`) comes closest to the real device.
- **Stack:** Vite + React 19 + TypeScript client; Express 5 server run with `tsx`. No database.
- **Libraries:** `@mediapipe/tasks-vision` (face detection), Web Speech API (speech recognition), `speechSynthesis` (text-to-speech), `MediaRecorder` (keeping the spoken question as audio). No other runtime dependencies.

## Where each step runs
- **tool_1 (speech recognition):** the browser's Web Speech API, chosen because nothing else was installed locally (no whisper, no ffmpeg). In Chrome this sends audio to Google's service, so it is not on-device. If the browser has no recognizer, a typed-question field appears as a fallback. Language follows `navigator.language`. Recognition runs in single-utterance mode, so it stops on its own after a pause. A second press, or a 15 s cap, also ends it.
- **tool_2 (face blurring):** runs in the browser, so the unblurred `snapshot_1` never reaches the server. It uses MediaPipe BlazeFace short-range (model file in `client/public/models`, wasm copied locally on install) at confidence 0.4. Each face box is padded (25 % horizontally, 35 % vertically), clipped to an ellipse, and blurred with a strong Gaussian blur applied twice. If blurring fails, the photo is **not** sent and the user hears why.
- **Order:** tool_1 runs before tool_2, as the design specifies, even though running them in parallel would be slightly faster.
- **model:** `server/provider.ts` holds `callModel()`, the single function to swap when changing providers. It runs `claude -p <prompt> --output-format json --system-prompt <system_prompt> --tools Read --allowedTools Read` with `CLAUDECODE` removed from the environment. The CLI's json mode takes no image argument, so `snapshot_2` is written to a private temp directory and the prompt tells the model to open it with the Read tool. The directory is deleted afterwards. The timeout is 90 s.
- **tool_3 (TTS):** browser `speechSynthesis`, with an adjustable rate (default 1.1×, saved in localStorage).

## Data formats
- Snapshot: JPEG data URL, quality 0.85, longest side at most 1280 px.
- `POST /api/answer` takes `{ snapshot, systemPrompt, question }` and returns `{ answer }`, or `{ error }` with status 400/502.
- Spoken question: a `MediaRecorder` blob (webm/opus in Chrome), kept as an object URL and playable in the history.
- The history holds only `snapshot_2` (blurred), the question audio and text, and the answer. It lives in memory and is lost on reload.

## Model prompts
- **System prompt (`system_prompt_1`):** see `client/src/systemPrompt.ts`. It asks for a direct answer first, one or two sentences (about 40 words at most), no markdown, locations relative to the camera or as clock positions, verbatim reading of text, guidance for re-aiming the camera when the photo is unusable, stated uncertainty for safety-critical questions, and no identification of people. The user can edit it under Settings; it is saved in localStorage.
- **User message:** says the photo comes from a blind or low-vision user's wearable camera, that faces may be blurred, gives the transcribed question, and asks for only the spoken answer text.
- **Validation of `answer` ("brief"):** in `validateAnswer()`, markdown and bullets are stripped, whitespace is collapsed, empty answers are rejected, and the answer is capped at 60 words (cut at a sentence end where possible).
- **No conversation memory.** The design's model state is only snapshot_2 + system_prompt + question, so each follow-up query is independent and takes a new photo.

## Interaction details
- **One button, behaviour by phase:**
  - idle: capture and start listening
  - listening: stop listening
  - working: a tick sound and "Still working"
  - speaking: interrupt the speech and start a new query (this is how "initiate another query to clarify or verify" works)
- **Feedback without sight:**
  - earcons: shutter click, rising two-tone when listening starts, a soft tick every 1.5 s while waiting for the model, low tones on error
  - an `aria-live` status line for screen reader users
  - errors are spoken aloud
- **Empty transcript:** the app says "I didn't hear a question…" and does not call the model.
- **Previous rounds:** each shows the blurred photo, how many faces were blurred, the question text and audio, the answer text, and a "Replay answer" button. Newest is first.

## Layout and styling
- Dark, high-contrast, single column (max 720 px):
  - live camera preview (4:3)
  - a huge yellow button (34 vh), red and pulsing while listening, grey while working, green while speaking
  - large status text
  - the history list
  - a collapsible Settings panel
- Base font is 18 px; the button has a thick focus ring and respects `prefers-reduced-motion`.

## Verification done
- `npm run typecheck`, `npm test` (4 server tests) and `npm run build` all pass.
- End-to-end run in headless Chromium (Playwright, outside the repo), with a fake camera showing a portrait photo and a stubbed speech recognizer. The page showed listening → blurring (1 face blurred) → thinking → speaking, and the CLI-backed model returned a brief answer that described the clothing without identifying the person.
- **Not tested:** real microphone recognition and audible TTS output. Both depend on the browser.

## Did the design remind me of a specific published system?
Yes, somewhat. Photo plus spoken question, answered for a blind user, is the setup of **VizWiz** (Bigham et al., UIST 2010). VizWiz used crowd workers as answerers, and its follow-up datasets showed that many such photos are badly framed. The overall concept, a wearable camera with a button, a multimodal LLM, and brief spoken answers, also reminded me of commercial products: Be My AI, Envision glasses, and camera smart glasses with voice assistants. It also reminded me of recent academic prototypes of LLM-powered wearables for blind and low-vision users, but I cannot confidently name the one this design describes, and I did not look it up.

These choices came from that background knowledge rather than from the design:
- **Re-aiming advice in the system prompt** ("tilt up", "move closer" when the photo does not show what is needed), from VizWiz findings on poor framing.
- **Clock-position directions, reading text verbatim, and flagging uncertainty on safety-critical items** (traffic lights, medication, expiry dates). These are common practice in blind and low-vision assistance tools, not stated in the design.
- **Never identifying people**, which goes beyond the design's face blurring.
- **Earcons and spoken errors as non-visual feedback**: general accessibility practice.

Everything else (the pipeline order, blurring before the model call, brief goal-oriented answers, one-button interaction, re-querying) comes from the design itself.
