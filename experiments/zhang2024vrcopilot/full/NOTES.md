# NOTES — decisions the design did not determine

## Platform and stack
- **VR → desktop web.** The design is a VR application. I built it as a desktop web app. A three.js 3D room with an orbit camera stands in for the headset. Mouse clicks on the floor stand in for controller pointing, and mouse drags stand in for grabbing.
- **Stack:** Vite + TypeScript + three.js on the frontend, with no UI framework (plain DOM panels). Node + Express on the backend, run with `tsx`. zod validates every model input and output.
- **Persistence:** workspaces live in memory and are mirrored to `localStorage`. There is no database and there are no user accounts.

## Model steps
- **Provider:** a single function, `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json --json-schema <schema> --system-prompt … --tools "" --no-session-persistence` with `CLAUDECODE` removed. Results are read from `structured_output`, with a fallback that parses JSON out of `result`. Every result is validated with zod.
- **Model choice:** model_2 (extraction) uses `haiku` for speed. model_3 (scene synthesis) uses `sonnet` for better layouts. Both can be overridden with `MODEL_2` and `MODEL_3`.
- **model_1 (speech-to-text) and model_4 (text-to-speech):** the Claude CLI cannot process or produce audio, so these two cannot follow the "every model step calls the Claude CLI" instruction. They use the browser Web Speech API (`SpeechRecognition`, `speechSynthesis`) behind `transcribe()` and `speak()` in `web/src/speech.ts`, so either can be swapped for a server-side STT/TTS model. Every speech field also has a typed fallback, which skips model_1. The pipeline log marks those entries as "specify (typed)".
- **model_3 (autoregressive transformer for indoor scene synthesis):** there is no such model locally. Claude plays that role, prompted as a scene-synthesis model, and returns categories, positions, sizes and orientations (plus name, style and colour so the result can be rendered). Four distinct prompts are used: object candidates, full room, wireframe layout, and furniture from constraints.
- **Prompts:** these are written in `server/models.ts`. They share a coordinate convention (metres, origin at the room centre, rotation 0 = front faces +z, back against the north wall) and the allowed category and style lists. Each prompt contains only the representations in the state that precedes its step. For example, the object-candidate prompt gets the current layout, the object_request and the location, but not the raw speech.
- **Validation of generative output (`server/validate.ts`):**
  - Categories come from a fixed set of 16.
  - Sizes are clamped to between 0.4× and 2.2× of each category's typical size.
  - Every footprint is clamped inside the room.
  - Object candidates are forced to exactly 3, with the requested category.
  - Furniture generated from constraints is forced to the rectangle's category and position, a footprint between 75% and 100% of the rectangle, and the rectangle's rotation (or +180°).
- **Data formats:** these are in `shared/types.ts`. `object_request` = {category, style, color, material, size_hint, details}. `room_request` = {room_type, style, palette, must_include[], object_count}. `wireframe_request` = {room_type, must_include[], object_count}. `type_request` = {type}.

## Interaction details
- **Layout:**
  - Top: a strip of workspace miniatures (top-down orthographic renders).
  - Left: a panel with three mode tabs — Furnish (processes 1+2), Auto room (3), Wireframe (4–6) — plus a room-size control.
  - Centre: the 3D view, with a floating selection toolbar.
  - Right: a "Pipeline" log that shows every transformation with its actor (human, model_n, tool), a spinner while it runs, and its output or error.
- **Process 1 (speech + pointing):** clicking the floor places a pulsing marker (`location`). Holding Space or the mic button is push-to-talk. Releasing it runs the pipeline. The three furniture_options appear as cards with rendered previews and *Regenerate* / *Cancel* buttons. Choosing a card places that item at the location, and its orientation is set by a deterministic rule: back to the nearest wall if it is within 1.2 m, otherwise facing +z. The loop is simply that the user points and speaks again.
- **Process 2 (catalog):** the "wrist-mounted catalog" became a filterable thumbnail grid in the side panel with 30 hand-made entries. Picking an item turns on a translucent ghost that follows the cursor. A click places it, `R`/`Q`/`E` rotate it, and `Esc` cancels.
- **Furniture assets:** there are no 3D asset files. Every category has a procedural model built from primitives (`web/src/furniture.ts`), parametrised by size, colour and style. The style changes legs, materials and plinths.
- **Process 3:** generation replaces the furniture in the active workspace, after a confirm dialog if the room is not empty. *Generate again* reruns model_3 with the same room_request, which is my reading of "the user can request another generation separately". Editing afterwards is by direct manipulation: drag to move, rotate with R/Q/E, delete with Del, and add more items from the Furnish tab.
- **Process 4:** wireframes are translucent rectangles coloured by category, with an outline, a darker strip marking the front edge, and a text label laid on the floor. Generating them switches to a top-down camera.
- **Process 5:**
  - Drawing mode is a toggle. While the user drags on the floor, speech recognition runs automatically (draw *while* saying the type).
  - When the stroke ends, the app waits 0.7 s for trailing speech and then finishes transcription. If nothing was recognised, a browser `prompt()` asks for the type as a fallback.
  - The stroke is normalised to an oriented bounding rectangle using its principal axis, snapped to the room axes when within 12°.
  - Rectangles can be moved by dragging, resized with a white corner handle, and rotated with keys.
  - I also allowed deleting rectangles (Del). The design's modify step keeps `wireframe_types_1`, so strictly it only changes geometry. Deletion is a practical addition.
- **Process 6:** *Convert to furniture* and *Back to wireframes* buttons carry the `conversion_request`. Going back restores the stored, unchanged wireframes (`wireframes_2`), as the loop in the design requires. Converting again regenerates the furniture. Earlier furnished rounds are not kept.
- **Process 7:** this runs right after each `object_request` is interpreted (process 1 only, as in the design). The confirmation text is a template: "Looking for a small blue velvet armchair. Here are three options." There is a "mute voice" checkbox.
- **Process 8:** *+ New room* adds an empty 6×5 m room, and *Duplicate* copies the active one. Clicking a miniature makes that workspace active. Shift-click multi-selects furniture, and Copy or ⌘C puts it on the clipboard. Pasting works with ⌘V into the active workspace or with a miniature's *Paste* button into any workspace. Pasted items keep their positions (offset 0.3 m when pasted into the same room) and are clamped to the target room.
- **Rooms:** the default is 6 m × 5 m × 2.7 m and can be resized from 2 m to 12 m. The two walls facing the camera are hidden (dollhouse view).
- **Styling:** a dark UI, with green, purple and grey badges for human, model and tool actors.

## Verification
- `npm run typecheck` is clean. `npm test` passes 7 tests covering stroke normalisation, clamping, orientation, and output validation. `npm run build` succeeds.
- Every model endpoint was called against the real Claude CLI (≈3–8 s per call).
- A headless-Chromium walkthrough ran processes 1, 2, 3, 4, 5, 6 (both directions), 7 (text step logged) and 8 (copy → new workspace → paste) through the UI with typed fallbacks. Real microphone input, TTS audio output, and dragging / resizing wireframes with the corner handle were not exercised by that automation.

## Did the design remind me of a specific published system?
Partly. The actor description "model_3 = autoregressive transformer for indoor scene synthesis" matches **ATISS** (Paschalidou et al., NeurIPS 2021), which generates object categories, positions, sizes and orientations autoregressively. The overall system — VR interior design driven by speech and pointing, with ATISS-style generation, wireframe scaffolding and miniature workspaces — reads like a recent CHI/UIST-style VR authoring paper that builds on ATISS. I cannot name that paper with confidence, and I did not look it up.

Choices that came from my knowledge rather than from the design:
- Framing model_3's output as a list of objects with category / position / size / rotation. The design's `furniture_attributes` description already says this; I only knew it matches ATISS's output.
- Letting the scene model also choose name, style and colour, which ATISS does not do. I added these so the objects can be rendered without an asset database. This goes beyond the design and is not taken from ATISS.

None of the UI layout or interaction choices came from a known system. They came from the design's text and my own defaults.
