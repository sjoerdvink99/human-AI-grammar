# NOTES — decisions the design did not determine

The design gave the eight process expressions and nothing else. The name was "System X", and there was no goal, no description, no representation descriptions, no references and no images. Everything below is my choice.

## Interpretation
- **Domain.** I read the identifiers (`manual_layout`, `furniture_catalog`, `room`, `wireframes`, `scaffolded_layout`, `furniture_attributes`, `workspaces`) as an interior-layout tool. The user furnishes a room by voice and direct manipulation, and the room is shown in 2D top-down.
- **Modes.** I made P1/P2 one **Manual** mode, P3 an **Automatic** mode, and P4/P5/P6 one **Wireframe** mode with two stages, *Zones* and *Furniture*. P7 runs inside P1. P8 is the workspace tab bar across all modes.
- **Room (`room_1`).** A rectangle, width × depth in cm, edited as metres in the toolbar. It is not a polygon.
- **One room per workspace.** Each workspace holds its own room plus separate manual, automatic and scaffolded layouts and wireframes. The canvas shows the layout of the current mode.
- **Audio models.** The Claude CLI cannot hear or speak, so:
  - `model_1 translate` uses the browser Web Speech recognition model.
  - `model_4 translate` uses browser `speechSynthesis`.
  - Both sit behind `src/speech.ts`.
  - Speech is submitted automatically when recognition ends, with no human review step, as the design has none.
  - A text field next to the mic is the fallback.
- **Separate model roles.** `model_2` (extract) and `model_3` (generate) have separate prompts and separate default models: haiku for extract, sonnet for generate. Each operation has its own system prompt and JSON schema.
- **Loop in P6.** I read the final `[tool translate] → wireframes_2 + wireframe_types_1` as a return to the wireframe state with the zones unchanged. "← Back to wireframes" switches back to the Zones stage. Each new conversion pushes the previous scaffolded layout into an "Earlier rounds" list, where it can be restored.
- **Generated plus drawn zones (P4 + P5).** Generating zones replaces earlier *generated* zones but keeps *drawn* ones, so the two compose. Drawn zones have a dashed border.
- **`conversion_request` (categorical).** A density choice: minimal, standard or full. It is followed by a "Convert" button.
- **P7 trigger.** P7 runs right after `object_request` is extracted. The confirmation is a template sentence ("Okay, looking for a small red velvet armchair."), shown and spoken. A header toggle turns the voice off.
- **P8 copy/paste.** Shift-click selects several items. Copy (button or Ctrl/Cmd+C) puts them on a clipboard, you switch tabs, then Paste (button or Ctrl/Cmd+V). Pasting goes into the current mode's layout of the active workspace. Items get new ids and are clamped into the new room. I added **New** and **Duplicate** workspace buttons and double-click to rename.

## Data formats
- Units are cm. The origin is the room's top-left corner, with y pointing down.
- Furniture has its **center** position, and `rotation` is one of 0/90/180/270. Zones have their **top-left** corner.
- Furniture record: `{name, category, width, depth, color(#hex), style, shape(rect|round)}`.
- There are 19 fixed categories and 8 zone types: sleeping, lounge, dining, work, reading, storage, play, entry.
- Request records:
  - `ObjectRequest {category, color, style, size, material, notes}`
  - `RoomRequest {purpose, occupants, style, mustHave[], avoid[], notes}`
  - `WireframeRequest {zones[{type, notes}], notes}`
  - `TypeRequest {type, label}`
- `FurnitureConstraint {zoneId, zoneType, bounds, density, room}`.
- Validation after every model call, in `shared/schemas.ts`:
  - Enum checks.
  - Hex colours are normalised.
  - Sizes are clamped to 20–400 cm.
  - Rotation snaps to 90°.
  - Positions are clamped inside the room. In P6 they are clamped inside their zone.
  - P1 candidates must match the requested category.
  - P3 drops categories listed under `avoid`.
- Persistence: localStorage. There is no backend database.

## Model prompts (`server/prompts.ts`)
- **Extract steps.** A shared system prompt: "convert a transcribed command into a structured request, use only allowed enums, don't invent requirements". Each extract step adds its own user prompt that names the allowed values.
- **Generate steps.** A shared "interior designer on a top-down plan" system prompt covering units, axes, realistic sizes, 60 cm walkways, no overlaps and wall placement.
  - P1 asks for 4 distinct candidates near the clicked point, using the current layout as context.
  - P3 asks for a full layout that respects mustHave/avoid.
  - P4 asks for non-overlapping zone rectangles.
  - P6 sends all zone constraints in one call and gets back pieces tagged with `zoneId`.
- Structured output comes from the CLI's `--json-schema`. The CLI runs with `--tools ""` and a temp cwd.

## UI / styling / interaction
- **Layout.** A header holds the brand, workspace tabs and the voice-feedback toggle. A 360 px left sidebar holds the mode buttons and the mode panel. The main area has a toolbar (room size, rotate, delete, copy, paste) above a large SVG floor plan.
- **Look.** Warm neutral palette with a terracotta accent, a 50 cm grid with heavier lines every metre, thick walls, and dimension labels in metres.
- **Furniture.** Drawn as simple hand-made top-down SVG symbols per category, coloured by the record's color. The same component renders the canvas pieces, candidate thumbnails (`furniture_options`) and catalog thumbnails.
- **Canvas interactions.**
  - Drag to move.
  - `R` rotates and Delete removes.
  - Esc clears the selection, location, drawn area and catalog choice.
  - The location shows as a crosshair marker.
  - Zones: drag a rectangle (at least 30 cm) to draw one, drag a zone to move it, and use the corner handle to resize the selected zone.
- **Generated output (`~`).** A spinner with step text ("Understanding request…", "Generating candidates…"), errors shown inline, and **Regenerate** buttons for candidates, the automatic layout and the scaffolded layout. The extracted request record is shown as labelled fields. P1 candidates appear in a 2-column gallery with name, size and style, and are committed only when the user clicks one.
- **Catalog.** 22 hand-written items in a 4-column grid. Click an item, then click the floor, or drag it onto the floor.

## Libraries / stack
- Vite + React 19 + TypeScript, with no UI kit and no state library (`useReducer`).
- Express 5 run with `tsx`, and `concurrently` for dev.
- Vitest, plus jsdom 24 for a smoke render test. The newest jsdom needs a newer Node than 20.17.

## Did the design remind me of a published system?
Yes. Voice commands combined with pointing at a spot, an automatic room layout, and a "wireframe zones → furniture scaffold" mode together reminded me of **LLM-assisted, speech-driven interior / furniture layout systems from HCI research, typically built for VR or AR**. Examples are VR room-design prototypes where the user points and says "put a sofa here", and the "LayoutGPT / Holodeck"-style line of work in which LLMs output furniture attribute records that a tool turns into a layout. I cannot name a single specific paper with confidence. Many of those systems run in immersive 3D, which suggested a VR implementation, but I deliberately built a 2D web floor plan because the design does not say VR.

Choices that came from that general background rather than from the design:
- Representing generated furniture as attribute records (category, dimensions, position, rotation) that a deterministic tool converts into a layout. This is the LayoutGPT/Holodeck pattern, and is how I filled in `furniture_attributes` and `wireframe_attributes`.
- Treating "wireframes" as functional zones (sleeping, dining, work…), and "scaffolded layout" as furniture generated inside those zones.
- Using the browser speech APIs for the speech-to-text and text-to-speech roles, and reading P7 as a spoken acknowledgement of what the system understood. This is common in voice-driven VR prototypes.
- Treating P8 "workspaces" as alternative layout variants you can copy furniture between, which is a common comparison feature in such design tools.

Everything else (the categories, zone types, density levels, prompts, UI layout and visual styling) is my own default, not taken from any specific system.
