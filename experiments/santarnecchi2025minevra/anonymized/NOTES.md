# NOTES: decisions the design did not determine

The design gives only three expressions with anonymous identifiers (r1–r14). It has no goal, no description,
no representation descriptions, no references and no images. So everything below the level of
"roles, media, actors and operations" was my choice.

## Interpretation of the system
| Design element | What the design fixes | What I chose |
|---|---|---|
| Overall purpose | audio instruction → text; text + a categorical artifact + a spatial artifact feed two pipelines ending in a human-modified spatial artifact | A **voice-driven 3D room builder**: speak an object, then generate it or find it, and arrange it in a 3D room |
| r1 (instruction audio) | spoken input | a microphone utterance captured by the browser |
| r2 (instruction language) | text | the speech transcript |
| r3 (artifact categorical) | one value from a fixed set | object **category**: furniture, plant, lighting, decoration, appliance, animal, vehicle, other. Default is furniture |
| r4 (artifact spatial) | spatial artifact, carried unchanged through each pipeline | the **3D scene**: a 10 m × 10 m room plus a list of placed objects with position, Y-rotation and uniform scale |
| r5 (instruction language) | composed by a tool | a templated image prompt: request, category, viewing instructions and a one-line scene summary |
| r6* / r7_1 (artifact visual) | a model generates a collection; the human selects one | 4 SVG drawings. Claude cannot output raster images, so it draws vectors |
| tool_2 modify r7_1→r7_2 | deterministic change to the image | **background removal + crop**. model_1 must put the backdrop in `<g id="background">` and the object in `<g id="object">`. The tool deletes the backdrop group (falling back to removing full-canvas rects) and crops the viewBox to the object's bounding box |
| model_2 generate r7_2→r8 (visual→spatial) | a second model turns the image into spatial data | **image → 3D**: Claude reads the SVG source and returns a JSON model of up to 48 primitives (box, sphere, cylinder, cone, torus) in metres |
| tool_3 compose r8 + r4 → r9 | merges the object into the scene | places it at the free floor spot nearest the room centre (ring search, footprint-based collision check) |
| human modify r9_1→r9_2 | direct editing | three.js TransformControls (move on the floor plane, rotate about Y), scale −/+ buttons, delete, undo/redo |
| r10 (instruction language) | composed by tool_1 | a query string `category: <c> \| terms: <keywords>` |
| tool_4 execute (twice) | deterministic execution | (a) keyword search over a **local library of 30 hand-built primitive 3D assets**, scored on tag/name matches with a category bonus; (b) fetching the selected asset's 3D model |
| r11* / r12 (artifact visual) | images to pick from | thumbnails rendered client-side with three.js from each hit's model |
| r13 (artifact spatial) | the retrieved spatial artifact | the asset's `Model3D` |
| How processes connect | 2 and 3 both continue from 1 and share r2, r3, r4 | one page. Steps 1 and 2 (voice, category) are shared, then two tabs, "Generate new" (process 2) and "Find in library" (process 3), with one shared scene |
| Triggers | none given | Process 1 runs when the user presses **Speak**. Processes 2 and 3 run when the user presses **Generate candidates** or **Search library**. After the human selection the rest of each pipeline runs automatically, because the design has no human step between selection and modification |

## Generative handling (`~`)
- model_1 runs as 4 parallel calls, one per candidate, each with a different style variation, so the 4 candidates differ. Each slot has its own loading spinner, error message, retry and ↻ regenerate. The whole set can also be regenerated.
- model_1 output is validated on the server: it must be an `<svg>` with an `#object` group. Scripts, event handlers, `foreignObject` and external hrefs are stripped, and a missing viewBox or xmlns is added. If validation fails the call is retried once, with the problems fed back to the model.
- model_2 output is constrained by `--json-schema` and validated with zod. Sizes are clamped to 1 cm–6 m and positions to a 6 m box, and the model is shifted so it rests on the floor. If validation fails it retries once. A **Retry** button and a "Rebuild 3D" link are available.
- The 3D object is placed automatically once generated. Review happens afterwards, in the human-modify step, where undo or delete reverts it.

## Model prompts
- model_1 system prompt: an SVG illustrator. viewBox 0 0 512 512, background in `#background`, object in `#object`, one centred object filling about 70% of the canvas, flat fills, no text, images, scripts or filters, under 8 KB. The user prompt is r5 plus a variation line.
- model_2 system prompt: convert a 2D picture into a 3D model built from primitives. It states the coordinate conventions (metres, y up, origin at the footprint centre, front faces +z), the size meaning for each shape, real-world dimensions, and 3–40 parts. The user prompt is the processed SVG source, its title and the scene summary.
- Both have r4 in their preceding state, so both receive a text summary of the scene (`describeScene`).

## Provider
- `callModel()` in `server/llm.ts` is the only provider boundary. It runs `claude -p <prompt> --output-format json --model $MODEL --tools "" --system-prompt … --json-schema …` with `CLAUDECODE` removed, reads `structured_output` (falling back to JSON parsed from `result`), and times out after 240 s.
- The default model is the `sonnet` alias, chosen for speed: about 5–6 s per call in testing.

## Speech (tool_5)
- The browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), with interim transcript display. No local speech-to-text engine (whisper, vosk) was installed and no API key was available. A **Type instead** text field is offered, and is shown automatically where speech isn't supported. That is a fallback route to r2 that the design does not include.

## Stack, layout and styling
- Vite + React 19 + TypeScript, three.js (OrbitControls, TransformControls), Express 5 run with tsx, zod, and vitest.
- Layout: a 420 px left control column of numbered cards (1 Say, 2 Category, 3 Get the object) and a full-height 3D viewport on the right. The viewport has a toolbar (undo/redo, selected object name, Move/Rotate, scale −/+, Delete, Clear scene) and object chips along the bottom.
- Look: warm off-white palette with an orange accent (#d0602c), rounded cards, and a checkerboard behind background-removed images. The image-to-3D steps appear as a strip: chosen → background removed → 3D object.
- Keyboard: ⌘/Ctrl+Z undo, ⇧⌘Z redo, Delete removes the selected object, G moves, R rotates, Esc deselects.
- Persistence: the scene is saved to localStorage. Scene versions (r9_1, r9_2, …) are kept in an in-memory undo/redo stack, capped at 100. Candidates and search results live only in component state, but survive switching tabs.

## Data formats
- `Model3D = { name, parts: [{ shape, position[3], rotation[3] (degrees), size[3] (full extents, metres), color "#rrggbb" }] }`
- `Scene = { objects: [{ id, model, source: generated|library, category, position[3], rotationY, scale }] }`
- `SvgImage = { id, title, svg }`

## Things not verified
- The microphone itself was not exercised in automated testing, because headless browsers have no microphone. The typed fallback was used to reach r2. Every other transformation was run end-to-end in Chromium against the real Claude CLI: compose → 4 candidates → select → background removal → 3D → placement → scale → undo, and compose query → search → select → fetch → placement.

## Did the design remind me of a published system?
Yes, in general terms but not with certainty. The chain *speech → text-to-image candidates → pick one → background removal → image-to-3D → place in scene*, with a parallel *search a 3D asset library → pick a thumbnail → place* branch, resembles the generative VR/AR scene-authoring research of 2023–2025. Examples include speech-driven "create objects in VR" systems such as Dreamcrafter or LLMR-style mixed-reality authoring tools. Those usually pair Stable Diffusion, rembg-style background removal and an image-to-3D model (Shap-E, TripoSR, Zero123-like), and retrieve from Sketchfab or Objaverse-style libraries. I can't name one paper that matches exactly, and I did not look any up.

These choices came from that background knowledge rather than from the design:
- reading r4/r9/r14 as a **3D scene**, and model_2 as an **image-to-3D** step (the design only says visual → spatial);
- reading tool_2 *modify* as **background removal**;
- reading tool_4 *execute* as **search in a 3D asset library** that returns thumbnails, followed by fetching the 3D asset;
- reading r3 as an object **category** (it could equally be a style or a target surface);
- using several image candidates as an intermediate preview before committing to 3D. The design's `*` fixes the collection, but the count of 4 is my choice.

I did not build a VR interface; it is a desktop browser 3D view. The SVG-and-primitives approach comes from the constraint that only the Claude CLI was available, not from any published system.
