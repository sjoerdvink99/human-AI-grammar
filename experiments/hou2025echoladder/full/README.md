# System X — voice-driven VR scene authoring

![Screenshot of the rebuilt app](screenshot.webp)

A browser-based (WebXR-capable) scene authoring tool, built from the Human-AI grammar design in `design.json`.
You speak a design request. A vision-language model looks at a top-down render of the room and proposes several
suggestions, each turned into executable actions. You apply, undo or regenerate each suggestion separately, and you
can also edit objects by hand.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
```

Requirements: Node ≥ 20.11, the `claude` CLI logged in (used for model_1), and network access the first time so
transformers.js can download Whisper (`Xenova/whisper-base.en`) and MiniLM (`Xenova/all-MiniLM-L6-v2`).

1. **Prepare the library (process 1).** Open **Asset library admin** (`/admin.html`) and click *Annotate unlabeled*.
   This repository already includes annotated labels and thumbnails in `data/`.
2. **Author.** On the main page, click **🎤 Speak** (or hold <kbd>V</kbd>), say a request, then stop. You can also type
   the request. Suggestions appear as cards: **Apply** / **Undo** toggles a suggestion, and **↻ Regenerate** asks for
   new actions for that suggestion.
3. **Edit by hand.** Click an object to select it. Then use the gizmo (W/E/R) or the inspector, or press Del to delete it.
   To add an object, pick a category in **Object library** and click a preview.
4. **VR.** Use **Enter VR** on a WebXR headset. The controller trigger presses panel buttons and selects objects.
   Grip grabs and moves an object. B/Y re-centres the panels.

Configuration: `MODEL_1` (claude model alias, default `sonnet`), `MODEL_2`, `MODEL_3` (transformers.js model ids),
`MODEL_TIMEOUT_MS`, `PORT`.

`npm test` runs the unit tests. `npm run build` type-checks and bundles the app. `node scripts/e2e-admin.mjs` and
`node scripts/e2e-main.mjs "<request>"` drive the running app headlessly through processes 1 and 2–8.

## Design → code

Actors: model_1 = Claude via `claude -p` (`server/llm.ts → callModel`, the only provider entry point);
model_2 = Whisper and model_3 = MiniLM (`server/local-models.ts`); tool = the three.js scene runtime and server code.

| Process | Transformation | Implementation |
|---|---|---|
| 1 Annotate 3D Asset Library | `[tool translate]` assets → thumbnails | `client/snapshot.ts renderThumbnail`, driven by `client/admin.ts`; saved by `POST /api/thumbnails/:id` |
| | `[model_1 extract]~` thumbnails → asset_labels | `server/annotate.ts annotateAsset` (validated by `shared/validate.ts validateAssetLabel`) |
| 2 Generate Suggestions | `[model_2 translate]` voice_request → request | `client/voice.ts` (record, 16 kHz PCM) → `server/local-models.ts transcribe` |
| | `[tool translate]` scene → scene_view | `client/scene.ts renderTopView` |
| | `[tool extract]` scene → object_parameters | `client/scene.ts extractObjectParameters` |
| | `[model_1 generate]~` → suggestions | `server/suggest.ts generateSuggestions` |
| | `[tool translate]` suggestions → suggestion_widgets | `client/widgets.ts renderWidgets` (desktop), `client/vr.ts drawMain` (VR) |
| | `[model_1 translate]~` → actions | `server/suggest.ts translateToActions` (one call per suggestion, run in parallel) |
| 3 Retrieve Assets for Add Actions | `[tool select]` actions → add_action | `server/retrieve.ts selectAddActions` |
| | `[model_1 generate]~` → asset_query | `server/retrieve.ts generateAssetQueries` |
| | `[model_3 match]` → matched_asset | `server/retrieve.ts matchAsset` |
| 4 Apply Suggestions | `[human select]` → selected_suggestion | Apply button / VR panel → `client/flows.ts toggleSuggestion` |
| | `[tool execute]` → scene_1 (loop) | `client/scene.ts execute` → `shared/sceneOps.ts applyActions` |
| 5 Regenerate Suggestion Actions | `[human select]` → regenerate_target | ↻ Regenerate → `client/flows.ts regenerate` |
| | `[tool translate]` → scene_view_2, `[tool extract]` → object_parameters_2 | `renderTopView`, `extractObjectParameters` (fresh) |
| | `[model_1 translate]~` → actions_2 | `POST /api/regenerate` → `translateToActions(…, previous)` |
| 6 Undo Applied Suggestion | `[human select]` → undo_target | Undo button (the same widget, selected again) → `toggleSuggestion` |
| | `[tool execute]` → scene_2 | `client/scene.ts undo` → `shared/sceneOps.ts undoRecord` (reverts only this suggestion's changes) |
| 7 Manually Modify Scene Objects | `[human select]` → object_selection | viewport click `client/editor.ts pick`; VR trigger `client/vr.ts` |
| | `[human modify]` → scene_3 | TransformControls gizmo and inspector (`client/editor.ts`); VR grab and object panel |
| 8 Manually Add Scene Objects | `[human select]` → asset_category | category buttons `client/library.ts renderLibrary` / VR library panel |
| | `[tool select]` → asset_previews | `client/library.ts previewsFor` |
| | `[human select]` → manual_asset_choice, `[tool execute]` → scene_4 | preview click → `client/flows.ts addFromLibrary` → `SceneManager.addAsset` |

The plan is in `PLAN.md`. The decisions the design left open are listed in `NOTES.md`.
