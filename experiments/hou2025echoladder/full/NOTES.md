# NOTES — decisions the design did not determine

## Platform and stack
- **Web app, with VR as an option.** The design describes an immersive VR system. I built a desktop three.js editor that can also enter immersive mode through WebXR (`Enter VR`). Desktop is the main, tested path. **The VR path has not been run on a headset.** I only checked that it compiles.
- **Libraries.** Vite + TypeScript, three.js (OrbitControls, TransformControls, VRButton), Express, `@huggingface/transformers`, vitest, and Playwright (for the e2e scripts only). There is no UI framework; panels are plain DOM.
- **Persistence.** JSON and PNG files in `data/`: `asset_labels.json`, `thumbnails/`, `scene_views/`, and an autosaved `scene.json`. Suggestion rounds live only in memory and are lost on reload.

## Models
- **model_1 (vision-language model).** Claude Code CLI: `claude -p --output-format json --model sonnet --system-prompt …`, with `CLAUDECODE` removed from the environment. Images are PNG files that the model opens with the `Read` tool (`--tools Read --add-dir data`). Calls that don't need images run with `--tools ""`. The prompt goes in on stdin. The reply is parsed as JSON and validated. If validation fails, the call is retried once with the error appended. Timeout is 240 s. Everything goes through `server/llm.ts callModel`.
- **model_2 (speech recognition).** Whisper base.en via transformers.js on the server. The browser records with MediaRecorder, and `decodeAudioData` in a 16 kHz `AudioContext` resamples to mono PCM before posting it. The endpoint was tested with macOS `say` audio. **The browser microphone path was not tested**, because the runs were headless.
- **model_3 (sentence embedding).** all-MiniLM-L6-v2 with cosine similarity. A match's score is the mean of its similarity to the asset's full label text ("name. category. labels") and to its name alone. Matching is limited to the query's category when that category has assets. I added the name term after a "wingback chair" query matched a sofa.

## Prompts and data formats
- **Annotation.** The prompt asks for `{name, category, labels[6–10]}`, preferably from a suggested category list (seating, table, bed, storage, lighting, plant, decor, rug, electronics, appliance). Names and categories are lower-cased.
- **Suggestions.** Always 3 per request (validation accepts 2–4), each `{title ≤ 6 words, description 1–3 sentences}`. The prompt includes the top view, a JSON list of object parameters (id, name, position, rotation, scale, size, colour, material), and a description of the coordinate system.
- **Actions.** A JSON schema of `add` (name, description, position, optional rotation/scale/colour/material), `modify` (objectId plus any of position/rotation/scale/colour/material) and `delete` (objectId).
  - Validation drops actions that refer to unknown ids and modify actions that change nothing.
  - It clamps positions to the room and scale to 0.1–5.
  - It enforces `#rrggbb` colours and a fixed material set: matte, glossy, metal, wood, fabric, glass.
- **What each prompt receives.** The suggestion-to-actions prompt does **not** include the original request, because `request_1` is not in that step's state in the design. The same function serves process 5, which also passes the previous actions (`actions_1` is in that state) and asks for a different realisation.
- **Asset queries.** One model_1 call per suggestion covers all of its add actions. The category must be one of the library's annotated categories (enforced). The description is asked to lead with the object type and leave out colour.
- **Scene view.** An orthographic render from straight above, 768 px on the long side, with a 1 m grid, each object's id drawn in red on its footprint, and "back wall (−z)" / "front (+z)" captions.
- **Coordinates.** Metres, y up. Position is the centre of the footprint on the floor. Rotation is in degrees, and y=0 means the object faces +z.

## Content
- **The 3D asset library is my own.** No models came with the design, so I wrote 32 procedural furniture and decor models built from primitives (`shared/assets.ts`).
  - Their ids (`m01`…) are deliberately opaque, so names and categories come only from model_1 (process 1).
  - Parts without a fixed colour take the object's colour and material.
- **Room.** A fixed 6 × 5 × 2.8 m room. The walls are rendered from the inside only, so you can look in from outside. The starter scene has a sofa, a coffee table and a TV.
- **`manual_assets` = `assets`.** The manual library is the same asset library. Its categories come from asset_labels, and unlabelled assets fall under "unlabeled". Previews are thumbnails rendered on the client.

## Interaction details
- **Process 2 trigger.** Click Speak to start and Stop to finish, or hold V. Once transcription finishes, suggestion generation starts automatically. The transcript shows in an editable text box, and typing a request is a fallback when no microphone is available.
- **Rounds.** Each request becomes a "round" of widgets at the top of the list. Older rounds stay listed and can still be applied or undone. Each round shows a thumbnail of the scene view that was sent to the model.
- **Widget states.** "Preparing actions…" while actions are generated (with a spinner), an error with Retry, then an action count and version.
  - An expandable action list shows, for each add action, the matched asset and its similarity score.
  - Apply and Undo are one toggle on the widget: selecting the same widget again undoes it (process 6).
- **Undo semantics.**
  - A modified field is reverted only if it still holds the value this suggestion set; otherwise the later change is kept and the user sees a toast.
  - Objects this suggestion added are removed.
  - Objects it deleted are restored at their original list position.
- **Regenerate.** If the suggestion is applied, its effects are undone first. Then a new scene view and parameters are captured, and new actions are generated. The new actions are **not** applied automatically, because the design's process 5 ends without a scene change; the user applies them with Apply (process 4). Every version of the actions is kept (`actionVersions`), but only the count is shown.
- **Process 3 timing.** It runs automatically on the server right after actions are generated or regenerated, so Apply is instant. If the library has no labels, add actions are dropped with a warning.
- **Manual editing.**
  - Desktop: click to select, a TransformControls gizmo (W/E/R modes), and an inspector with numeric position/rotation/scale, a colour picker, a material menu and Delete.
  - VR: the trigger selects, the grip grabs and moves an object (only yaw is kept when it is released), and a panel offers rotate ±15°, bigger/smaller, a colour cycle, a material cycle and delete.
- **Manual add.** Desktop places the new object at a random spot near the room centre and selects it. VR places it on the floor 1.5 m in front of the user.
- **Layout.** A three-column dark UI: request and suggestions on the left, 3D viewport in the centre, inspector and library on the right. VR uses three canvas-texture panels in an arc in front of the user.
- **Developer review of labels.** The admin page has a table of thumbnails, names, categories and labels, with a per-row Re-annotate button. There is no manual label editing, because the design gives developers no modify step.

## Verification
- `tsc` passes, `vite build` passes, and 7 unit tests pass (validation; execute and selective undo).
- With the app running, Playwright walked through every process:
  - process 1: 32/32 assets annotated
  - process 2: 3 suggestions, each with 4–12 actions
  - processes 3, 4, 6, 5: apply, apply, undo, regenerate and re-apply all changed the saved scene as expected
  - processes 8 and 7: added a plant, changed its rotation and material, click-selected an object and deleted it
- model_2 was tested through its endpoint with synthesized speech; it transcribed "Add a reading lamp next to the sofa." correctly.
- **Retrieval is limited by the small library.** Curtains matched a mirror, and LED candles matched a table lamp, because the library has nothing closer.

## Did the design remind me of a published system?
Yes. The combination of a VR authoring system, spoken requests, a VLM that reads a top-view image plus object parameters, several suggestion widgets that each turn into action lists, per-suggestion apply/undo/regenerate, and retrieval of assets annotated offline by a VLM and matched by sentence embeddings resembles the LLM- and VLM-assisted VR scene authoring systems published at HCI venues around 2024–2025. I don't recall one specific paper and title with confidence, so I can't name it reliably. I did not look anything up.

Choices that came from general familiarity with that family of systems rather than from the design:
- Describing the scene to the model as an **id-labelled top view plus a JSON parameter list** with an explicit coordinate convention. The design only says "top-view scene image and object parameters".
- An **add / modify / delete** action vocabulary with absolute transforms, colour and material.
- Making Apply/Undo a **toggle on the same widget**. The design does say "select it again to undo".

Everything else above was my own default. That includes the procedural asset library, the web/WebXR platform, the undo rule that keeps later changes, and undoing before regenerating.
