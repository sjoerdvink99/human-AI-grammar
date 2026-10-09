# NOTES — decisions the design did not determine

The design gives only types and flow. It has no goal, no descriptions, no representation contents, no references
and no images, and every identifier is opaque (`r1`–`r11`). So almost everything below beyond the structure is my choice.

## Interpretation (the largest decision)
- **Domain:** describing an image for people who can't see it. The flow had to fit: image + instruction → several
  texts and a list; a human picking between two texts; a *second* human producing audio that a tool turns into text;
  a model revising the texts using that text. An image-description task fits this well.
- r2 instruction = purpose and audience of the description.
- r3 = title; r4 = short (alt-text) description; r5 = detailed description; r6* = key visual details.
  r3 is not revised in P4, because the design drops it from P4's output. It stays on screen unchanged.
- r7 (selection categorical over r4 + r5) = which description the owner uses: `short` | `long`.
- r8 (instruction categorical) = a topic the owner asks the describer about. Fixed set: people, setting, action, text, colors_mood, missing.
- human_1 = image owner; human_2 = a separate describer person with their own page/link.
- r9 = recorded voice note; `[tool translate]` = speech-to-text; r10 = transcript.
- r11 (selection categorical) = how the voice note is used: `add` | `correct` | `rewrite_voice`.
- P4 uses the **latest** voice note as r10. There is no picker for older notes, because the design has no such selection.
- The trigger for P1 is the "Describe image" submit, plus "Regenerate from image" as the P4→P1 loop. P3 can be repeated with a new topic (the P4→P3 loop).

## Stack and architecture
- Node 20 + Express 4 (the only dependency). Vanilla ES-module frontend, no build step. Tests use `node:test`.
- Model calls are asynchronous: the POST returns 202 and the client polls `GET /api/sessions/:id` (1.5 s while busy, 4 s otherwise). I chose this over streaming for simplicity.
- Persistence: in-memory map mirrored to `data/<uuid>/session.json`, with the image and audio files next to it. If the server restarts, the `busy` flag is cleared.
- Uploads are base64 in JSON (limit 25 MB request, 10 MB image). Images: PNG/JPEG/WebP/GIF. Audio: webm/ogg/mp4/mpeg/wav.
- Versioning: every generate/revise appends to `versions[]`, and `current` points at the one shown. A dropdown restores earlier versions, and details that are new in a revision are highlighted.
- `preferred` (r7) is reset after a fresh generation, but kept across revisions.

## Model
- `callModel({system, prompt, schema, imagePath})` in `server/model.js` spawns `claude -p --output-format json --json-schema <schema> --append-system-prompt <system>`. The prompt goes in on stdin and CLAUDECODE is removed from the environment.
- The image reaches the model by giving the CLI only the `Read` tool, with `--add-dir` set to the session folder. The prompt says to read the image first. Without an image, no tools are given.
- The CLI's `structured_output` is used, falling back to parsing `result`. The timeout is 240 s.
- Validation happens in code (`validateDescriptions`): no empty fields, short description ≤ 300 chars, detailed ≤ 3000, and 3–12 details (blank ones are dropped and long ones trimmed). The title is cut to 80 chars. A failed call or failed validation is retried once, then shown as an error.
- Prompts: one system prompt ("accurate, concrete descriptions for people who cannot see the image; never invent; JSON only"). Each operation has one user prompt: generate (instruction + required outputs) and revise (instruction, current r4/r5/r6, transcript marked as possibly mis-recognised, mode text).
- The revise call also gets the image (r1 is in P4's preceding state), so the model can check what the describer says.

## Transcription
- No local STT was installed and there is no API key. The browser's Web Speech API runs during recording, with continuous and interim results. The transcript is an editable textarea, so the describer can fix errors or type if recognition isn't supported. The audio is still recorded with MediaRecorder and stored, so the owner can play it back.

## UI
- Owner page: a two-column grid (it stacks below 860 px).
  - Left: the image, an editable instruction with "Regenerate", and an "Ask a describer" card (topic buttons, a share link with Copy/Open, voice notes with audio players).
  - Right: the title, a version selector, two description cards with "Use this one" / "✓ In use", key details, and a "Revise with the latest voice note" card with three mode buttons.
- A spinner overlay with a status text shows while a model call runs. The controls are disabled meanwhile.
- Describer page: the image plus a question phrased from the topic, Record/Stop, playback, the transcript and Send. After sending it says "Sent" and waits for the next question.
- Neutral light theme, system font, blue accent. All text is rendered with `textContent` (no HTML injection).

## Verification
- `npm test` passes: validation, prompt contents, and an end-to-end run of all four processes with a stubbed model.
- Run against the real CLI: generation (~9 s) and a `correct` revision both returned valid, sensible output.
- **Not verified in a browser:** I had no browser available. The pages and scripts serve and pass syntax checks, but nobody has clicked through the UI, and the microphone and Web Speech parts are untested.

## Did the design remind me of a published system?
Not strongly. The abstract structure doesn't point to one specific system, and no references were given. The
combination of an image, generated alt-text-style descriptions, and a second sighted human giving spoken input
loosely brought to mind accessibility research. This includes remote sighted-assistance and image-description tools for blind and
low-vision people (VizWiz-style human-in-the-loop visual question answering, and recent AI-assisted alt-text authoring
tools). That general familiarity, not knowledge of any one system, led to these choices: image *description* as the domain, the
short-vs-detailed split for r4/r5, and the "sighted describer answers a question" reading of human_2. The specific
topic set, revision modes, layout, and everything technical were my own choices.
