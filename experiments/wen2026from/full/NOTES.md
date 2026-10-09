# NOTES: decisions the design did not determine

## Stack and libraries
- **Backend:** Node 20, Express 5 and TypeScript, run with `tsx`. There is no separate build step for the server.
- **Frontend:** Vite and vanilla TypeScript with DOM APIs. There is no UI framework.
- **VR engine (tool_1):** three.js r187 with WebXR (`VRButton`). Desktop users look around with `OrbitControls`.
- **One server:** Express runs Vite in middleware mode during development and serves `dist/` in production.
- **Tests:** `node:test` through `tsx --test`. They cover the deterministic tools (the SVG sanitiser and the sound renderer). I also walked through the full app in headless Chromium (Playwright) during development; that script is not part of the repo.

## Model provider
- All model steps go through `callModel()` in `server/provider.ts`. It spawns `claude -p --output-format json --json-schema <schema> --system-prompt <…> --tools "" --no-session-persistence --model $CLAUDE_MODEL` with `CLAUDECODE` deleted from the environment. The prompt is sent on stdin, and the code reads `structured_output`, falling back to JSON extracted from `result`.
- The default model is `sonnet`, chosen for latency. You can override it with `CLAUDE_MODEL`.
- **Distinct model roles:** model_1 to model_6 each have their own system prompt and JSON schema. They all run on the same underlying LLM, because only the Claude CLI is available.
- **model_5 (text-to-image) as SVG:** Claude "paints" a 2048×1024 equirectangular SVG. The prompt fixes the conventions: the horizon sits at y=512, the edges wrap seamlessly, and x=1024 is straight ahead. The result is sanitised (scripts, event handlers, external references and `<image>` are removed) and validated (it must be a single SVG with at least 5 shapes). The step retries once. The identifier says "hdr", but the output is an 8-bit SVG, not an HDR image.
- **model_6 (sound generation) as a synthesis recipe:** Claude writes a procedural recipe of up to 8 layers of five kinds: noise (white, pink or brown, with lowpass and swell), drone, chirps, drops and chimes. `server/soundSynth.ts` clamps every parameter and renders a 24 s, 22.05 kHz mono WAV with a 2 s crossfade, so it loops seamlessly. The clip is held in server memory and served at `/api/soundscape/:id.wav`.
- **model_4 select:** the schema has an `enum` of the predefined companion ids, and the server checks the id against the roster again. A name the model invents is rejected.
- **tool_2 (conversational AI service):** speech becomes text through the browser Web Speech API. The text goes to `callModel()` with the companion's persona and the scene context taken from vr_sanctuary, and the reply is spoken with browser `speechSynthesis`. The reply is plain spoken text of 1–3 sentences. The prompt includes guidance to point to crisis resources if needed. The last 16 turns of history go in as context, because the loop keeps earlier rounds.

## Model prompts (summary)
- **Manager questions (P1.1, P1.3, P1.5):** each prompt is built only from the representations in the preceding state. P1.3, for example, sees support_need and environment_preference, but not the earlier question. Each prompt asks for a one-sentence acknowledgement, the question, and 2–3 examples, within 55–60 words.
- **scene_spec (P1.7):** a fixed schema with the fields title, emotional_need, mood, environment (setting, time_of_day, weather, key_elements, colour_palette as hex), soundscape (description, elements) and companion (role, personality, appearance, voice).
- **skybox_prompt (P1.8):** 60–120 words describing a seamless 360° equirectangular panorama at eye height, with no people and no text.
- **sound_prompt (P1.9):** a record with description, mood, overall_intensity from 0 to 1, and 1–6 layers, each with source, character and prominence.

## Companions
- There are six predefined characters in `shared/companions.ts`: Maya, Leo, Amara, Kenji, Sofia and Sam. Each has a summary for model_4, a persona for tool_2, appearance parameters, and voice pitch, rate and gender preference.
- "Realistic human characters" were not possible without assets. The companions are procedural, stylised three.js humanoids with idle breathing, blinking, head tracking toward the user, and mouth movement and head nods while speaking.
- The voice is picked by matching common system voice names to the gender preference.

## Interaction and layout
- **Two columns:** the left holds a chat with the Companion Manager, with an opening greeting that is static text. The right holds the pipeline cards, one per step from P1.7 to P1.15. Each card shows the actor and operation tag, a status (waiting, a spinner while generating, ✓ `<id>_1`, or failed) and the step's output:
  - scene_spec as a definition list with colour swatches;
  - sound_prompt layers with prominence bars;
  - the companion card;
  - the panorama image;
  - the six cubemap faces read back from the GPU;
  - an audio player;
  - the waveform of the decoded soundwave.
- **Generative output (`~`):** each step has a loading state. A failed step gets a **Retry** button that resumes the pipeline. Each generative step gets a **↻ Regenerate** button, which also invalidates every step that depends on it. The design has no human review step in this pipeline, so nothing waits for approval.
- **Concurrency:** the pipeline runs as a dependency graph. model_5 → tool_1 translate and model_6 → tool_1 translate run in parallel after model_4, to save time; the design lists them one after another. Each still uses only the inputs the design gives it.
- **Trigger for process 1:** the user types a support need into the chat. The design says only "when a user expresses a need".
- **VR view:** a full-screen three.js scene.
  - The background and environment are the cubemap, rotated so the centre of the panorama faces the user.
  - Lighting is a hemisphere light tinted from the scene_spec palette, plus a directional light.
  - The companion stands 1.5 m in front of the user, with a soft contact shadow.
  - Captions appear on a floating canvas panel above the companion, so they are readable in a headset.
  - The ambience plays as a looping `THREE.Audio` (non-positional) and is ducked while the companion speaks.
- **Process 2 controls:** push-to-talk with the XR controller trigger (`selectstart`/`selectend`), the "Hold to talk" button, or the Space key. A text field is the fallback. **End conversation** stops the loop, and **Leave sanctuary** returns to the builder. The transcript stays visible for all rounds.
- **Visual style:** a warm off-white and terracotta palette, rounded cards, and a system font.

## Persistence and data formats
- No database. State lives in one client object (`src/state.ts`) with fields named after the design's identifiers. Generated WAVs stay in server memory until restart.
- The API uses JSON over POST, with one endpoint per model step (`/api/<identifier>`).

## Did the design remind me of a published system?
Partly. The overall idea reminded me of research on VR or "metaverse" spaces for emotional support and relaxation: a natural scene, ambient sound, and an embodied conversational agent, with skyboxes generated by text-to-image services such as Blockade Labs Skybox and cubemaps assembled in Unity. I don't recall one specific paper with this exact pipeline (a "Companion Manager" coordinating specialised assistants), so I can't name a system with confidence.

Choices that came from that general background knowledge rather than from the design:
- Treating `skybox_hdr` as an equirectangular 2:1 panorama, and `tool_1 translate` as equirectangular → cubemap conversion. The design only says "convert into a cubemap"; equirectangular is the usual format for skybox generators.
- Push-to-talk on the controller trigger, with the conversational service as STT → LLM → TTS.
- Calm-nature defaults in prompts and examples, such as lakeshores, birdsong and soft wind.

Everything else, including the six companions, the SVG painting stand-in for model_5, the synthesis-recipe stand-in for model_6, the layout and the prompts, was decided here for this build.
