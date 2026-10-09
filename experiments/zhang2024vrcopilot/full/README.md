# System X — voice, pointing and wireframe room authoring

![Screenshot of the rebuilt app](screenshot.webp)

A browser implementation of the "System X" design (`design.json`): furnish a 3D room by speaking while
pointing, by picking from a catalog, by generating a whole room, or by sketching labeled 2D wireframes
that get converted into furniture. Several workspaces hold room variants, and furniture can be copied between them.

## Run

```bash
npm install
npm run dev          # Express API on :3001 + Vite on http://localhost:5173
npm test             # tests for the tool steps and output validation
npm run typecheck
npm start            # production build served by the API server on :3001
```

Requirements: Node 20+, the `claude` CLI logged in. Voice input needs Chrome or Edge (Web Speech API);
every voice field also has a typed fallback. Environment: `MODEL_2` (default `haiku`), `MODEL_3`
(default `sonnet`), `CLAUDE_BIN`, `PORT`.

## Controls

- Left-drag on empty space orbits, right-drag pans, and the wheel zooms. Left-click selects objects (shift adds to the selection), and left-drag moves them.
- `R` rotates by 90°, `Q`/`E` rotate by ±15°, `Del` deletes, `⌘/Ctrl+C` copies and `⌘/Ctrl+V` pastes. `Space` (hold) is push-to-talk for the current tab. `Esc` cancels.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Voice + pointing | human specify (speech + point) | `RoomView.onFloorClick` → `location`; `speechInput()` in `web/src/main.ts` |
| | model_1 translate | `transcribe()` — `web/src/speech.ts` |
| | model_2 extract → object_request | `extractObjectRequest()` — `server/models.ts` |
| | model_3 generate~ → object_candidates | `generateObjectCandidates()` — `server/models.ts` (validated in `server/validate.ts`) |
| | tool translate → furniture_options | `suggestFurniture()` + `renderThumbnail()` — `web/src/processes.ts`, `web/src/furniture.ts` |
| | human select → furniture_choice | option cards in `showOptions()` — `web/src/main.ts` |
| | tool compose → manual_layout | `placeFurniture()` — `web/src/processes.ts` |
| 2 Catalog | human select → catalog_choice | `renderCatalog()` / `setCatalogChoice()` — `web/src/main.ts`, `CATALOG` in `web/src/catalog.ts` |
| | human compose → manual_layout | ghost placement `RoomView.setMode('place')` → `placeFurniture(…, 'human')` |
| 3 Full room | human specify / model_1 translate | `speechInput(#speech-room)` → `transcribe()` |
| | model_2 extract → room_request | `extractRoomRequest()` — `server/models.ts` |
| | model_3 generate~ → furniture_attributes | `generateRoomFurniture()` — `server/models.ts` |
| | tool translate → automatic_layout | `generateRoom()` — `web/src/processes.ts`; `RoomView.render()` |
| | human modify | drag / rotate / delete in `web/src/scene.ts`, `rotateSelection()` / `deleteSelection()` in `main.ts` |
| 4 Wireframe layout | human specify / model_1 translate | `speechInput(#speech-wire)` |
| | model_2 extract → wireframe_request | `extractWireframeRequest()` — `server/models.ts` |
| | model_3 generate~ → wireframe_attributes | `generateWireframeLayout()` — `server/models.ts` |
| | tool translate → generated_wireframes + generated_types | `toWireframes()` / `generateWireframes()` — `web/src/processes.ts` |
| 5 Draw + arrange | human specify (draw + say type) | draw mode in `RoomView`; `startTypeSpeech()` / `finishDrawnArea()` — `main.ts` |
| | model_1 translate → type_text | `transcribe()` |
| | model_2 extract → type_request | `extractTypeRequest()` — `server/models.ts` |
| | tool translate → drawn_wireframe + drawn_type | `normalizeStroke()` — `shared/geometry.ts` |
| | tool compose → wireframes | `addDrawnWireframe()` — `web/src/processes.ts` |
| | human modify | move / corner-handle resize / rotate in `web/src/scene.ts` |
| 6 Convert | human specify → conversion_request | "Convert to furniture" / "Back to wireframes" buttons — `main.ts` |
| | tool compose → furniture_constraints | `toConstraints()` — `web/src/processes.ts` |
| | model_3 generate~ → furniture_attributes | `generateFromConstraints()` + `fitToConstraint()` — `server/models.ts`, `server/validate.ts` |
| | tool translate → scaffolded_layout | `convertToFurniture()` — `web/src/processes.ts` |
| | human modify | as in process 3 |
| | tool translate → wireframes (loop) | `backToWireframes()` — restores the stored wireframes unchanged |
| 7 Spoken confirmation | tool translate → confirmation_text | `confirmationText()` — `web/src/processes.ts` |
| | model_4 translate → confirmation_audio | `speak()` — `web/src/speech.ts` |
| 8 Workspaces | human select → active_workspace | miniature strip `renderWorkspaces()` — `main.ts`; `store.setActive()` — `web/src/state.ts` |
| | human select → copied_furniture | shift-click selection + Copy → `store.copy()` |
| | human compose → workspaces | Paste (⌘V or a miniature's "Paste" button) → `store.paste()` |

The model provider is a single function, `callModel()` in `server/llm.ts`. It runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Each
transformation appears in the **Pipeline** panel together with its actor and its output.
