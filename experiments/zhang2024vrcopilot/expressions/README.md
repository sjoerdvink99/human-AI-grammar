# Room Layout — voice-driven interior layout (from `design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

A top-down floor-plan editor that lets you furnish a room by speaking. It has three modes:

- **Manual**: click a spot and say what should go there, or place items from the catalog.
- **Automatic**: describe the room and get a complete layout.
- **Wireframe**: first set up functional zones (generated, or drawn and named by voice), then convert them to furniture.

All layouts live in several **workspaces**, and you can copy furniture between them.

## Run

```bash
npm install
npm run dev        # API on :3001 (tsx), UI on http://localhost:5173 (Vite, proxies /api)
# or
npm start          # build, then serve UI + API on http://localhost:3001
```

Requirements:

- Node 20 or newer.
- The `claude` CLI, installed and logged in.
- Chrome or Edge, which provide speech recognition through the Web Speech API. In other browsers, type the commands into the same field.

Environment variables:

- `EXTRACT_MODEL` sets the model for extract steps. Default: `haiku`.
- `GENERATE_MODEL` sets the model for generate steps. Default: `sonnet`.
- `CLAUDE_BIN` sets the path to the CLI.
- `PORT` sets the server port.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Model provider

Every text model step goes through `callModel()` in `server/model.ts`. It runs `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, and reads `structured_output`. To use a different provider, replace that one function.

The audio steps run in the browser, in `src/speech.ts`:

- `model_1 translate` (speech to text) uses `transcribe()`, the Web Speech recognition model.
- `model_4 translate` (text to speech) uses `speak()`, `speechSynthesis`.

## Design → code map

| Process | Step | Code |
|---|---|---|
| P1 manual layout | human specify (location + speech) | `Canvas.tsx` `onUp` → `setLocation`; `VoicePanel.tsx` |
| | model_1 translate | `src/speech.ts` `transcribe` |
| | model_2 extract → object_request | `server/prompts.ts` `extractObjectRequest` (`/api/extract/object`) |
| | model_3 generate~ → object_candidates* | `generateObjectCandidates` (`/api/generate/candidates`) |
| | tool translate → furniture_options* | `FurnitureShape.tsx` `FurnitureIcon` (gallery in `ManualPanel.tsx`) |
| | human select → furniture_choice | `ManualPanel.tsx` `choose` |
| | tool compose → manual_layout | `src/tools.ts` `placeAt` + reducer `addItems` |
| P2 catalog | human select → catalog_choice | `ManualPanel.tsx` catalog grid (`setCatalogChoice`) |
| | human compose | `Canvas.tsx` click / `onDrop` → `placeAt` |
| P3 automatic layout | specify / model_1 / model_2 extract → room_request | `AutomaticPanel.tsx`, `extractRoomRequest` |
| | model_3 generate~ → furniture_attributes* | `generateRoomLayout` |
| | tool translate → automatic_layout | `tools.ts` `attributesToLayout` |
| | human modify | `Canvas.tsx` drag; `R` / Delete; toolbar |
| P4 generated wireframes | specify / model_1 / model_2 extract → wireframe_request | `WireframePanel.tsx` `onWireframeCommand`, `extractWireframeRequest` |
| | model_3 generate~ → wireframe_attributes* | `generateWireframes` |
| | tool translate → generated_wireframes* + types* | `tools.ts` `zoneSpecsToZones` |
| P5 drawn wireframes | human specify (drawn_area + speech) | `Canvas.tsx` draw drag → `setDrawnArea`; `WireframePanel.tsx` |
| | model_1 / model_2 extract → type_request | `extractTypeRequest` |
| | tool translate → drawn_wireframe + drawn_type | `tools.ts` `areaToZone` |
| | tool compose → wireframes* | reducer `addZone` |
| | human modify | `Canvas.tsx` zone move/resize; zone list (label/type/delete) |
| P6 scaffolded layout | human specify conversion_request | density selector in `WireframePanel.tsx` |
| | tool compose → furniture_constraints* | `tools.ts` `zonesToConstraints` |
| | model_3 generate~ → furniture_attributes* | `generateZoneFurniture` (`/api/generate/zone-furniture`) |
| | tool translate → scaffolded_layout | `attributesToLayout` + reducer `commitScaffold` (keeps earlier rounds) |
| | human modify | `Canvas.tsx` |
| | tool translate → back to wireframes (loop) | "← Back to wireframes" (`setWireStage: zones`); rounds in "Earlier rounds" |
| P7 confirmation | tool translate → confirmation_text | `tools.ts` `confirmationText` |
| | model_4 translate → confirmation_audio | `speech.ts` `speak` |
| P8 workspaces | human select active_workspace | workspace tabs in `App.tsx` |
| | human select copied_furniture* | shift-click on the canvas, then Copy / Ctrl+C (reducer `copy`) |
| | human compose → workspaces_2 | Paste / Ctrl+V (reducer `paste`, `tools.ts` `pasteItems`) |

Shared record types, JSON schemas and validators are in `shared/schemas.ts`. The validators enforce the allowed categories and zone types. They also keep every piece inside the room, and in P6 inside its zone.
