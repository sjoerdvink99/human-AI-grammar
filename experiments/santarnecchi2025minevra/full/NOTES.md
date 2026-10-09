# NOTES — decisions the design did not determine

The design fixed the three processes, their steps, actors, and the meaning of each representation
(including "four candidate images", "four matching 3D assets", move/rotate/resize/delete, and
re-running with another prompt). Everything below was my choice.

## Stack and libraries
- **Vite + TypeScript, no UI framework**; **three.js 0.187** with WebXR (`VRButton`), `OrbitControls`,
  `TransformControls`, `GLTFLoader`. One codebase serves desktop and headset.
- **Express 5** backend run with **tsx**; Vite runs in middleware mode so there is one process / port.
- **zod** for request and model-output validation; **vitest** for unit tests of the deterministic tools.
- Playwright (installed only under `.cache/e2e`, not an app dependency) for a headless walkthrough.

## Model provider and substitutions
- All model steps call `callModel()` (`server/model.ts`), which spawns
  `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`
  with `CLAUDECODE` removed from the environment, reading `structured_output` (falling back to JSON
  extracted from `result`). Model via `CLAUDE_MODEL`, or per role `CLAUDE_MODEL_MODEL_1/2`. 180 s timeout.
- **model_1 (text-to-image diffusion) → Claude writing SVG.** Prompt requires a 512×512 SVG with
  two layers, `<g id="background">` and `<g id="object">`, three-quarter view, shading. Four separate
  calls run in parallel, each with a variation hint (faithful / different silhouette / different
  palette / stylised) so candidates differ and arrive independently. Output is sanitised (scripts,
  event handlers, foreignObject, external hrefs stripped) and always rendered via `<img>` data URLs.
- **tool_2 (background removal) → deterministic SVG editing**: delete the `background` layer
  (balanced-tag scan), then any rect covering ≥95 % of the canvas outside the object layer.
  Shown before/after on a checkerboard.
- **model_2 (image-to-3D reconstruction) → Claude reading the background-free SVG** and returning a
  JSON model of 1–80 primitives (box, sphere/ellipsoid, cylinder, cone, capsule, torus) with
  position, Euler rotation in degrees, size, `#rrggbb` colour, metalness, roughness, plus a name
  and a realistic `heightMeters`. One automatic retry if validation fails. The client normalises
  the model to rest on the floor and scales it to `heightMeters`.
- model_2 receives only image_2 (not the prompt), following the design's state.

## tool_1 compose (deterministic, server-side)
- **augmented_prompt** = user prompt + environment style phrase (e.g. "medieval castle hall, stone
  and dark wood") + names of up to 8 objects already in the scene ("It will stand next to: …") +
  fixed framing instructions (single whole object, centered, plain background).
- **search_query** = content words of the prompt (stop-word removal, crude singularisation) plus
  environment boost tags. Terms must match (name 5, tags/category 3, description 1);
  environment tags only re-rank (+0.5 each, max +2). Top four are returned.
- How vr_scene is represented to the server: only a summary (object names + origin).

## tool_4 online 3D library
- **Poly Haven** public API (CC0, no key) instead of Sketchfab: Sketchfab downloads need an OAuth
  token not available here. The catalogue (~520 models) is fetched and cached for an hour;
  thumbnails are proxied through `/api/library/thumbnail/:id` (so they can be drawn into the VR
  canvas); the 1k glTF and its textures are downloaded to `.cache/library/<id>/` and served
  from `/library-assets/`. Native metre scale is kept unless it disagrees with the catalogue's
  dimensions by >3×. The design's identifier `sketchfab_scene` is kept in comments/types.

## tool_5 speech-to-text
- Browser **Web Speech API** (`SpeechRecognition`, interim results shown live, language =
  browser locale). Microphone button disabled with a tooltip where unsupported.

## tool_3 VR engine and environment
- `environment` is a fixed set of six presets: living room, office, forest, beach, space station,
  medieval castle — each a procedural backdrop (floor, walls or open sky, fog, lights, decor such as
  trees, sea, star field, torches). Switching environments keeps placed objects.
- Placement: 2.5 m in front of where the user looks, on the floor, turned to face the user; if the
  footprint overlaps an existing object it slides sideways, alternating left/right.
- The newly placed object is auto-selected so the user can immediately modify it.

## Layout and interaction
- Desktop: left control panel (380 px, dark theme) + full-height 3D viewport. Panel sections:
  Environment chips, Request (textarea = "virtual keyboard" on desktop, mic button, two mode
  buttons "✨ Generate (GenAI)" / "📚 Find in library" — choosing the mode starts the run), Current
  request (step tracker, context-aware prompt/query shown, 2×2 candidate grid with per-candidate
  regenerate ↻ and retry on failure, image_1/image_2 pair, model stats), Scene objects (list with
  GenAI/Library badge, select, delete; Move/Rotate/Resize/Delete buttons for the selection),
  Earlier requests (history of the last 20 runs).
- Enter in the prompt field starts GenAI mode. A run can be cancelled (aborts in-flight requests;
  late results are ignored). Starting a new run moves the current one to history.
- After an image/thumbnail is picked, the remaining steps run automatically (no confirm step,
  since the design has none); other candidates become non-clickable.
- Desktop manipulation: click to select, `TransformControls` gizmo, keys W/E/R (move/rotate/resize),
  Delete/Backspace, Esc; resizing is kept uniform; rotation limited to the vertical axis; objects
  are pushed back above the floor after edits.
- VR: a floating canvas-texture panel to the user's left mirrors the desktop panel: environment
  buttons, prompt display, QWERTY virtual keyboard (space, ⌫, clear), 🎤 talk, the two mode
  buttons, status, four candidate/thumbnail tiles, image_2 preview, cancel. Controllers show a
  ray; trigger clicks the panel or grabs an object (move/rotate with the hand); while holding,
  thumbstick ↑/↓ resizes, ←/→ spins, A/X deletes.
- No persistence across reloads (the scene lives in the browser session).

## Not verified
- The WebXR path (VR panel, controller grab, speech in a headset browser) type-checks but could
  not be run here — no headset. Speech input also could not be exercised headlessly.
- Verified: unit tests (8), typecheck, production build, API walkthrough of both pipelines, and a
  headless-Chromium walkthrough of processes 2 and 3 including placement and deletion.

## Did the design remind me of a specific published system?
It reads like the family of recent CHI/UIST/IEEE VR research prototypes that put generative 3D
content creation inside VR — e.g. **LLMR** (Microsoft, "Large Language Model for Mixed Reality",
CHI 2024), **VRCopilot** (UIST 2024) and **Dreamcrafter** (2024) — and the combination
"text-to-image → pick one of four → background removal → image-to-3D, *or* Sketchfab retrieval,
with voice input in VR" strongly suggests a specific paper of that kind, but I cannot name the
exact system with confidence, and I did not look it up.

Choices that came from that general background knowledge rather than from the design:
- Representing generated 3D content as LLM-authored primitive compositions (the approach used in
  LLMR-style systems) — chosen mainly because only a text model was available.
- Using a pointing ray + trigger grab and a floating world-space panel as the VR interaction idiom,
  which is the common pattern in such prototypes.
- Treating "context-aware" as adding environment style and nearby objects to the prompt.
Everything else (environment presets, scoring, layout, prompts, Poly Haven) was my own choice.
