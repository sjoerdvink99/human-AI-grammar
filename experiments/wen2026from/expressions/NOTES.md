# NOTES — decisions the design did not determine

The design has two process expressions and nothing else: no goal, no description, no
representation descriptions, no references and no images. Everything below beyond the step structure
was decided by me.

## Interpretation and scope
- **Purpose.** The identifiers (`support_need`, `environment/sound/companion` questions,
  `skybox`, `soundscape`, `vr_sanctuary`, `utterance`, `reply`) suggest a wellbeing tool. A person
  describes what they need support with, and a guide co-creates a calming VR space with them. The guide's tone
  is gentle and non-clinical, and it never diagnoses.
- **Triggers.** Process 1 starts when the person submits their support need. Each question is
  generated after the previous answer. After the third answer, steps 7–15 run automatically because
  no human step comes between them. Process 2 starts when the person presses "Enter your sanctuary".
  Its loop repeats with every push-to-talk and has no end condition; the person leaves with "Back".
- **Representations dropped between states are not passed on.** For example, model_1's later
  questions do not see earlier questions, model_5 sees only `skybox_prompt`, model_6 sees only
  `sound_prompt`, and tool_1 compose receives no scene_spec, so the sanctuary does not know the title or
  grounding phrase.

## Representations (contents and data formats)
- `scene_spec`: JSON record `{title, support_summary, intention, environment{setting,
  time_of_day, weather, mood, palette[3–6 hex]}, sound{elements[], intensity soft|moderate|lively},
  companion{preference, temperament}, grounding_phrase}`, validated with zod (`shared/types.ts`).
- `skybox_prompt`: 80–180 words of prose (validated to 40–1500 characters).
- `sound_prompt` (instruction record): `{description, mood, tempo still|slow|moderate,
  duration_seconds 15–60, layers[{source, prominence 0–1}]}`.
- `companion_choice`: fixed set `cat dog rabbit bird fox turtle none`. The set is enforced by the
  JSON schema, by zod, and by a final check in code.
- `skybox_hdr`: **no image model is available**, so model_5 paints an equirectangular
  2048×1024 SVG. The server sanitises it (removes scripts, event handlers, `<text>`, `<foreignObject>` and
  external hrefs, and forces the viewBox), and the browser rasterises it to a canvas. The result is not
  truly HDR: it is an 8-bit LDR image.
- `skybox_cubemap`: six 512×512 canvases in three.js order (px, nx, py, ny, pz, nz), produced by
  bilinear equirect→cube resampling. The centre of the panorama faces −z, straight ahead.
- `soundscape`: **no audio model is available**, so model_6 writes a synthesis score using a fixed
  vocabulary (wind, rain, waves, stream, fire, birds, crickets, chimes, drone, rumble, each with gain,
  brightness, rate, pitch_hz and pan). `server/synth.ts` renders that score to a 22.05 kHz 16-bit stereo WAV,
  sent as base64 JSON. Both parts live inside `generateSoundscape`, so a real text-to-audio provider can
  replace that one function.
- `soundwave`: a decoded Web Audio `AudioBuffer`, peak-normalised, with a 2 s equal-power
  crossfade from tail to head so it loops seamlessly, plus 600 waveform peaks for display.
- `vr_sanctuary`: a three.js scene with the cubemap background, hemisphere light tinted from the
  sky and ground faces, an ambient loop that fades in over 3 s and ducks while the companion speaks,
  and a procedural low-poly companion about 1.3 m ahead and slightly to the left with idle and talking
  animations. It is WebXR-enabled (`VRButton`, `local-floor`), and on desktop you drag to look around.
- `utterance` (instruction audio): captured with the Web Speech API's SpeechRecognition as
  push-to-talk (hold the button, the Space bar, or a VR controller trigger) and turned into a transcript. A
  typed fallback is always available. Raw audio is not kept.
- `reply` (artifact audio): text spoken with `speechSynthesis`. Pitch and rate depend on the
  companion. The transcript shows the last 8 lines, and all turns are kept in `state.p2.turns`.

## tool_2 generate
The design marks this step as a non-generative **tool**, so replies are deterministic. Keyword rules
cover greeting, breathing, anxiety, sadness, tiredness, anger and positive talk. Replies rotate
through templates by turn index, and the fallback reflects pronouns back, ELIZA-style. Phrases about
self-harm or suicide always get a fixed safety reply that points to trusted people, emergency services
or a crisis line. I added this rule because of the wellbeing context.

## Model prompts and configuration
- One provider function, `callModel()` in `server/llm.ts`, spawns
  `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`
  with `CLAUDECODE` deleted from the environment, the prompt on stdin, and cwd `/tmp`. The schema comes from zod (draft‑7,
  `$schema` removed, because the CLI rejected the 2020‑12 meta-schema reference). Output is validated
  again with zod. On invalid output the call is retried once, with the error appended to the prompt.
- model_5 uses **plain-text mode** (`textField`), not `--json-schema`. Asking for a large SVG
  inside structured JSON output timed out after 6 minutes during testing; plain text takes about 30 s.
- Each model role has its own system prompt: model_1 is the guide, model_2 writes skybox prompts,
  model_3 writes sound prompts, model_4 classifies companions, model_5 paints panoramas as SVG
  (with explicit projection rules for wrap-around, horizon at y=512, and smooth zenith and nadir), and
  model_6 is a synthesis sound designer. Prompt texts are in `server/models.ts`.
- Models: `sonnet` by default and `haiku` for model_4. Either can be overridden with
  `MODEL_<ROLE>` or `MODEL_DEFAULT`. Timeouts are 240 s, or 300 s for model_5.
- **Concurrency:** model_6 starts as soon as `companion_choice` exists, so it runs in parallel with
  model_5, because the two share no inputs or outputs. Its result is still committed in design order.

## Handling `~` (generative steps)
- Each question has an "Ask differently" control that regenerates it. Errors show inline with a
  "Try again" button.
- Steps 7–15 appear as a list with a status for each step (pending, running, done, error) and an
  inline view of each output: the spec as key/value pairs with colour swatches, prompts as prose, the
  sound prompt as a record, the companion as a chip, the panorama image, the cubemap as a cross layout,
  an audio player with the synthesis layers, and the waveform. A failed step can be retried from that step.
- The design has no human review step before the sanctuary is composed, so there is no approval gate.
  The person sees everything and then chooses to enter.

## Layout and styling
- Dark, calm theme with teal and peach accents and a system font. During creation there are two
  columns: chat intake on the left and the pipeline on the right. The sanctuary view is full-screen,
  with a top bar (Back, ambience volume, a "drag to look" hint) and a bottom overlay (transcript,
  hold-to-talk button, text field, status line).

## Stack and libraries
- Node 20, Express 5 and zod 4 on the server, run with tsx. The client uses Vite 6, vanilla
  TypeScript and three.js 0.187 (with VRButton). Tests use `node:test`. There is no persistence: state lives in
  memory in the browser.
- Companions are built from three.js primitives with flat shading, so no external 3D assets are needed.

## Verification status
- `npm run typecheck`, `npm test` (5 tests: SVG sanitiser, WAV renderer for every layer type,
  cubemap projection, companion enum, responder) and `npm run build` all pass.
- Every server model step (model_1 question and compose, model_2 to model_6) was called against the
  real CLI with a sample conversation and returned valid output. Typical times: about 3–7 s for text steps,
  about 4 s for model_6 including rendering, and 30–45 s for the model_5 SVG.
- **Not verified:** the in-browser steps (SVG rasterisation, cubemap conversion, audio decoding and
  looping, three.js and WebXR rendering, speech recognition and TTS). They compile and are reachable
  from the UI, but I could not drive a browser or headset here. The cube-face orientation has unit tests,
  but nobody has looked at the result in a browser.

## Did the design remind me of a published system?
Yes, somewhat. The combination of an LLM-guided interview, a generated 360° skybox converted from
an HDR/equirectangular panorama to a cubemap, a generated soundscape, an animal companion and a
voice conversation loop in VR resembles recent HCI research prototypes that use generative AI to
create personalised "restorative" or "therapeutic" VR environments for stress and anxiety relief.
I can't name one specific paper with confidence, so I did not model the app on any particular system.
Choices that came from this general familiarity rather than from the design:
- The framing as a mental-wellbeing or anxiety-relief sanctuary, and the gentle, non-clinical guide persona.
- Reading `skybox_hdr` as an equirectangular panorama like those made by skybox-generation services, and
  `soundscape` as text-to-audio ambience.
- Reading the companion as a calm pet-like animal, and choosing the candidate set (cat, dog, rabbit, bird, fox, turtle).
- Reading tool_2 as a voice pipeline (speech in, speech out). In such systems this is often an
  external conversational-voice service, but the design says *tool*, so I implemented it deterministically.
- The crisis-safety reply, which comes from general good practice for wellbeing apps.
