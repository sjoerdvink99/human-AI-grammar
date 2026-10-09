# Scene Assistant (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A 3D scene editor built from `design.json`. You speak or type a request; the assistant looks at a render of the
scene and the object parameters, proposes several suggestions as cards, and compiles each one into executable
actions. You can apply, undo or regenerate any suggestion, edit objects directly, and add library assets by hand.
The asset library is labelled automatically by a vision model from rendered thumbnails.

## Run

```bash
npm install
npm run dev        # API on :8787 (tsx) + Vite on :5173 → open http://localhost:5173
npm run typecheck && npm test && npm run build
node scripts/walkthrough.mjs data/shots   # headless walkthrough of every process (needs `npm run dev`)
```

Needs the Claude Code CLI (`claude`) on PATH and logged in. Every model call goes through
`server/model.ts › callModel()`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE`
removed from the environment. `MODEL_1` / `MODEL_3` env vars override the models (`sonnet` / `haiku`).
Voice input uses the browser's speech recognition (Chrome/Edge/Safari); you can always type instead.

## Design → code

| process | transformation | code |
| --- | --- | --- |
| 1 | `[tool translate]` assets → thumbnails | `client/offscreen.ts › renderThumbnails`, uploaded by `client/main.ts › prepareLibrary` |
| 1 | `[model_1 extract]~` thumbnails → asset_labels | `server/index.ts POST /api/label-assets` · `server/prompts.ts › labelAsset*` |
| 2 | `[model_2 translate]` voice_request → request | `client/voice.ts › createTranscriber` |
| 2 | `[tool translate]` scene → scene_view | `client/offscreen.ts › captureSceneView` |
| 2 | `[tool extract]` scene → object_parameters | `shared/tools.ts › extractObjectParameters` |
| 2 | `[model_1 generate]~` → suggestions | `POST /api/suggestions` · `prompts.suggestions*` |
| 2 | `[tool translate]` suggestions → suggestion_widgets | `client/widgets.ts › renderSuggestionWidgets` |
| 2 | `[model_1 translate]~` → actions | `POST /api/actions` · `prompts.actions*` |
| 3 | `[tool select]` actions → add_action | `shared/tools.ts › selectAddActions` |
| 3 | `[model_1 generate]~` add_action → asset_query | `server/index.ts › resolveAddAction` · `prompts.assetQuery*` |
| 3 | `[model_3 match]` asset_query + asset_labels → matched_asset | `resolveAddAction` · `prompts.match*` (fallback `keywordMatch`) |
| 4 | `[human select]` widget → selected_suggestion; `[tool execute]` → scene | "Apply" · `shared/tools.ts › executeActions` |
| 5 | `[human select]` regenerate_target; `[tool translate]`, `[tool extract]`; `[model_1 translate]~` → actions_2 | "Regenerate" · `client/main.ts › translateSuggestion` |
| 6 | `[human select]` undo_target; `[tool execute]` → scene_2 | "Undo" · `shared/tools.ts › undoActions` |
| 7 | `[human select]` object_selection; `[human modify]` → scene_3 | click in view + gizmo / inspector · `client/viewer.ts`, `main.ts › modifyObject` |
| 8 | `[human select]` asset_category; `[tool select]` previews; `[human select]` choice; `[tool execute]` → scene_4 | `client/manualPanel.ts`, `shared/tools.ts › addAssetToScene` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
