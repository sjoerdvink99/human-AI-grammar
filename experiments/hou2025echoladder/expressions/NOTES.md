# NOTES — decisions the design did not determine

The design contained only the eight expressions: no goal, description, process descriptions, representation
descriptions, references or images. Everything below was my choice.

## Domain and overall interpretation
- **What "spatial" means**: an interactive 3D room scene (objects on a 20×20 m floor) edited in the browser on a desktop.
  I did not build for VR/AR, though voice input and "widgets" could point that way.
- **Assets**: 24 procedural assets made of primitives (boxes, cylinders, spheres, cones) in `shared/assets.ts`, so nothing
  has to be downloaded. Ids are opaque (`a01`…) so the semantic labels really do come from the vision model.
- **`assets` vs `manual_assets`**: both are the same library. Manual browsing (process 8) uses a hand-written
  `catalogCategory`. AI retrieval (process 3) uses the model-made `asset_labels`.
- **Starting scene**: a sofa, a coffee table and a potted plant.

## Process interpretation
- **Process 1 trigger**: runs on page load for any asset without a label. Results are cached in `data/asset_labels.json`
  and `data/thumbnails/`. A "Relabel library" button forces a rerun. Thumbnails go to the model in batches of 6, run in parallel.
- **Process 2 trigger**: the "Get suggestions" button, Enter in the text field, or the end of a voice recording when it produced text.
  The transcript stays editable before you send it.
- **Order of the widget and action steps**: cards appear as soon as suggestions arrive, showing a spinner. Then one
  `model_1 translate` call per suggestion runs in parallel and fills in that card's action list. This follows the
  design's order (widgets come before actions).
- **Process 3 timing**: add actions are resolved on the server right after each action set is produced (and again after
  a regeneration). So "Apply" is instant and the card already names the matched asset.
- **Process 4 loop (`scene_1` → `scene_1`)**: "Apply" runs the suggestion's actions on the scene and keeps an undo record.
  The loop means you can go on applying other suggestions. An applied suggestion can't be applied again or regenerated until you undo it.
- **Process 6**: undo puts back every object the action set touched: objects it added are removed, objects it moved or
  removed are restored. Other edits stay. I did not add a global undo/redo stack because the design has none.
- **Process 5**: renders a fresh `scene_view_2` and re-extracts `object_parameters_2` from the *current* scene. The previous
  action set goes into the prompt as "rejected, produce a different realisation". Earlier versions are kept in
  `entry.history`, and the card shows a version badge (`v2`).
- **Process 7**: click to select (blue box). The transform gizmo has Move (floor plane), Rotate (vertical axis only) and
  Scale (uniform), with W/E/R shortcuts. The toolbar inspector edits the name and tint, clears the tint, or deletes the object.
- **Process 8**: category buttons → thumbnail gallery with the model's labels as captions (full label in the tooltip) →
  clicking an item adds it at the next free slot in front of the scene.
- **Rounds**: each request makes a new round of cards. Earlier rounds stay listed below, so their undo still works.
  Hovering a card highlights the objects it targets in orange.

## Data formats
- `Scene = {objects: [{id, assetId, name, position:[x,y,z], rotationY (deg), scale (uniform), color?}]}`, saved in localStorage.
- `ObjectParameters = {id, name, position, rotationY, scale, color?, bboxSize}`. The bounding box is computed from the parts.
- `AssetLabel = {assetId, name, category, description, tags[], colors[]}`.
- `Suggestion = {id, title, description}`.
- `ActionSet = {suggestionId, version, ops[]}`, with ops `add | move | rotate | scale | recolor | remove`.
  Each add op has a free-text `description`, and process 3 fills in its `assetId` and `name`.
- `AssetQuery = {category, description, tags[]}`.
- Scene views are 768×512 PNGs from a fixed overview camera at (0, 9, 11) with a grid and axes, so the coordinate
  conventions in the prompt stay true. Thumbnails are 256×256 PNGs.

## Model calls
- **Provider**: Claude Code CLI behind `server/model.ts › callModel()`. Structured output uses `--json-schema`, and the
  prompt goes in on stdin. Images are passed as file paths with only the `Read` tool allowed, and `--add-dir` set to that folder.
  All other calls run with `--tools ""`.
- **model_1** = `sonnet`: labels, suggestions, actions, asset queries. **model_3** = `haiku` with its own retrieval
  prompt: matching. The design's `model_3 match` reads like an embedding model, but the CLI has no embeddings, so I
  used a separate Claude setup. Its answer is checked against the library ids, with a keyword-overlap fallback.
- **model_2** (speech to text): the browser's Web Speech API. Claude can't transcribe audio and no local Whisper or
  ffmpeg is installed. This is the only model step that does not use the Claude CLI.
- **Prompts** (in `server/prompts.ts`): each model operation has its own system prompt and schema. They share a
  "scene conventions" paragraph (metres, y up, floor extent, camera direction, degrees). Suggestions: 3–4 alternatives,
  ordered by how likely they are to satisfy the request, with the names of library objects as context. Actions: the op
  vocabulary, ids only from the object list, and avoid overlaps using `bboxSize`.
- **Validation** (`shared/tools.ts`): suggestions need a title (at most 6 are kept). Ops with unknown targets, malformed
  vectors or non-hex colours are dropped. Positions are clamped to the floor and scale to 0.1–10. Labels are trimmed and lower-cased.
  An add op with no match is shown as a warning and skipped at execution.

## Libraries, stack and styling
- Vite + TypeScript + three.js (OrbitControls, TransformControls). Plain DOM with no UI framework. Express + tsx for the API.
  Vitest for the deterministic tools. Playwright (dev only) for `scripts/walkthrough.mjs`.
- Layout: a 3-column grid. Left is "Add asset" (process 8), the centre is the 3D viewport with a floating toolbar and
  inspector (process 7), and the right is the request box and suggestion cards (processes 2, 4–6). Dark header with the
  library status. Neutral light theme with blue accents; applied cards turn green.

## Verification
- `tsc` passes, 7 unit tests pass, and `vite build` succeeds.
- The headless walkthrough (`scripts/walkthrough.mjs`, screenshots in `data/shots/`) reached every process with real
  Claude calls: 24/24 assets labelled, 4 suggestions with resolved add actions, apply (3→6 objects), undo (→3),
  regenerate (v2), manual add, and select + recolour.
- Not exercised automatically: microphone input (headless has no speech recognition) and gizmo dragging. Both are wired
  to the same state updates as the tested paths.

## Did the design remind me of a published system?
Partly. The asset pipeline (render thumbnails → vision model writes labels → an "add object" description becomes a query
→ a separate model matches the query to labelled assets) reminded me of **Holodeck** (Yang et al., CVPR 2024). There,
Objaverse assets are annotated by GPT-4V from rendered views and retrieved through embeddings. Voice requests + a scene
analyser that extracts object parameters + an LLM that writes executable scene edits reminded me of **LLMR** (Large
Language Model for Mixed Reality, De La Torre et al., CHI 2024). The suggestion-widget interaction (several
alternatives, apply/regenerate/undo per suggestion) did not match any specific system I can name with confidence.

Choices that came from that knowledge rather than from the design:
- Reading `model_3 match` as an embedding or retrieval component, and so giving it a separate, cheaper configuration
  plus a deterministic fallback (Holodeck-style retrieval).
- The label fields (name, category, description, tags, colours), modelled on the kind of annotation Holodeck stores.
- Reading `[tool extract] → object_parameters` as a scene-analyser summary (ids, transforms, bounding boxes) passed to the model, as in LLMR.
- Treating actions as structured edit operations (not generated code). LLMR generates Unity code. I chose a safer
  JSON op vocabulary because the design types `actions` as `record`, not `formal`.
