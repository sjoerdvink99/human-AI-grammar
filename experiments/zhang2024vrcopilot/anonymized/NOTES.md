# Implementation notes — decisions the design did not determine

The design has eight process expressions only: no name beyond "System X", no goal, no descriptions
(system or process), no representation descriptions, no references and no images. Everything below
is therefore my choice.

## What the system is

- **Overall interpretation.** A voice-driven 2D scene builder. The recurring `(… artifact spatial)` is a
  scene canvas of placed objects; `instruction audio → language → record` is speech → transcript →
  structured request; `artifact record*` → `artifact visual*` is model-generated drawing data rendered
  by code. The choice of a *2D vector* scene (not 3D/AR/VR) was made because it is buildable in a web
  page without an image model.
- **Unified spatial artifact.** r1, r11, r16, r33 and r36 are all the same scene canvas in the app
  (the design does not say whether they are the same thing). The layout (r21/r29) is a separate
  canvas, toggled with "Layout view / Scene view".
- **What visuals are.** The model emits vector primitives (rect, circle, ellipse, polygon, path, line)
  in a 100×100 local box; the deterministic "tool translate" validates them and renders SVG. No raster
  image generation.
- **Process triggers** (no process descriptions existed): P1/P3/P4/P5 are triggered by a voice (or typed)
  request and auto-chain transcript → extract → generate. P6 is triggered by "Render scene". P7 runs
  automatically after P1's extract (toggle "Speak the request back"); I applied it only to r5 (P1) as the
  design names only r5. P8 runs on "Apply". P2 is drag-and-drop from the library at any time.
- **Meaning of individual representations** (my inferences):
  - r3/r23: rectangle drawn on the canvas; r1 placement target / new layout region.
  - r5: `{subject, attributes[], style, count}`; r14: `{theme, elements[], style}`; r19: `{theme, elements[]}`;
    r26: `{label, description}`.
  - r6: `{name, category, shapes[]}` candidates; r15: same plus scene bbox `x,y,w,h` (and `regionId` in P6).
  - r9: library = every candidate ever generated in P1 (selected or not), max 200, newest first.
  - r22/r28/r30 labels: fixed set of 17 (sky, ground, grass, water, mountain, tree, plant, building, house,
    road, person, animal, vehicle, furniture, cloud, sun, object); unknown labels are coerced to `object`
    in code.
  - r31: style, fixed set flat / pastel / night / monochrome / retro.
  - r32: per-region instruction `{regionId, label, description, style, x, y, w, h}`.
  - r34: template sentence "Drawing N options of SUBJECT, ATTRS, in a STYLE style."
  - r37: arrange operation (align ×6, distribute ×2, same size, bring to front, send to back);
    r38: multi-selection of scene objects (shift-click or marquee).
- **P6 loop closure.** `tool translate` back to r29_2 copies each edited object's box to its region
  (matched by `regionId`); labels are unchanged; regions whose object was deleted keep their box.
- **P3/P6 replacing the scene.** Generated scenes replace the canvas; the previous scene is kept in memory
  for "Restore previous scene" (human review/revert for the `~` step).
- **P1 compose.** The chosen visual is stretched to fill the drawn region exactly.
- **P2 compose.** Drop places a 160×160 object centred on the drop point; "Add to canvas" uses the
  current region if one is drawn, else the centre.

## Models and providers

- **model_1 (speech → text):** browser Web Speech API (`SpeechRecognition`). The Claude CLI cannot
  transcribe audio and no local STT (whisper, etc.) was installed. Audio is also recorded with
  `MediaRecorder` and offered for playback as the r2/r12/r17/r24 representation. A typed text field is
  always available as fallback. Note: in Chrome the recognizer sends audio to Google's service.
  Swap point: `src/speech.ts`.
- **model_2 (extract):** `claude -p --model haiku` with `--json-schema` structured output.
- **model_3 (generate):** `claude -p --model sonnet` with `--json-schema`. One prompt per operation
  (object candidates, scene, layout, region rendering), all in `server/prompts.ts`.
- **model_4 (text → speech):** macOS `say` → WAV on the server; browser `speechSynthesis` fallback.
- CLI flags: `--output-format json --tools "" --no-session-persistence --system-prompt <role system>`,
  run in the OS temp directory with `CLAUDECODE` removed; timeouts 90 s (model_2) / 240 s (model_3).
  Single seam: `server/model.ts callModel`.
- **Prompts:** see `server/prompts.ts`. Defaults inside prompts: 4 candidates (max 6), 4–14 scene
  objects, 3–12 layout regions, 4–25 primitives per object, transparent background for objects.

## Validation (`shared/sanitize.ts`)

Colors restricted to hex/rgb()/a named whitelist; path data restricted to path commands and numbers;
coordinates clamped; at most 80 shapes; shapes rendered as React elements (no innerHTML). Objects
with no valid shapes are dropped; an empty result yields an error with "Regenerate". In P6 the server
forces each rendered object's box to equal its region's box and drops objects with unknown regionIds.

## UI, layout, styling

- Three columns: left process panel (320 px), centre canvas (1000×625 scene units, scaled), right
  library (240 px). Header tabs for modes: Add object (P1+P7), Generate scene (P3), Layout (P4–P6),
  Arrange (P8). The library (P2) is always visible.
- Each intermediate representation is shown as a small card labelled with its design id (r4, r5, …).
- Neutral grey/white system-ui styling, blue for selection/primary actions, dark mic button that turns
  red and pulses while recording. Pastel per-label colors on the layout.
- Canvas interactions: drag to draw region (region tool), click / shift-click / marquee to select,
  drag to move, bottom-right handle to resize, Delete/Backspace removes, Esc clears.
- Mic: click to start, click to stop (toggle, not push-to-talk).

## Stack and persistence

Vite + React 19 + TypeScript, Express 5 run with `tsx`, Vitest. No state library (React state +
a small `usePersistent` hook). Scene, layout, library and the read-back toggle persist in
`localStorage`; no server-side storage.

## Not implemented / caveats

- No undo/redo beyond "Restore previous scene"; no rotation; no export.
- Speech recognition availability depends on the browser; tested end-to-end with the typed fallback
  (headless browser has no microphone). All eight processes were walked through in a headless
  Chromium against the real CLI.

## Did the design remind me of a published system?

Somewhat. The combination of **speech + a drawn region → generated candidates → pick one → placed into
the scene**, plus a **labelled semantic layout that is turned into a scene** reminded me of voice- and
sketch-driven creative tools from HCI research, in particular work like *GenAssist*-style /
"speech + sketch" scene authoring and generative AR/VR world-building systems (e.g. LLM-driven
"speak to create objects in a 3D scene" prototypes such as **LLMR** or **DreamCodeVR**), and the
layout-to-image idea of semantic-map conditioned generation (**GauGAN / SPADE**-style labelled regions
rendered into an image). I could not pin it to one specific paper with confidence.

Choices that came from that background knowledge rather than from the design:
- Reading the labelled `spatial*` + `categorical*` collection as a **semantic layout** (sky, water,
  tree…) to be "rendered" in P6 — from SPADE/GauGAN-style semantic maps. The fixed label vocabulary is
  modelled on such segmentation labels.
- Reading r31 (instruction categorical) as a **style** choice applied to the whole render.
- Reading P7 as a **spoken read-back/confirmation** of what the system understood — a common pattern
  in voice-interface research.
- Treating the audio pipeline as speech-recognition → LLM extraction → LLM generation of structured
  object descriptions, as in LLM-based voice world-builders.
Everything else (2D vector rendering, arrange ops, UI layout, prompts, label set, styles) is my own
choice for a buildable web version.
