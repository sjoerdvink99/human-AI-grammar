# PLAN — "System X": voice-driven room layout editor

The design has no goal, descriptions, representations, references or images. From the identifiers
(manual_layout, furniture_catalog, room, wireframes, scaffolded_layout, workspaces, *_speech) I infer:
a top-down interior-layout editor where the user arranges furniture in a room by voice and direct
manipulation, in three ways (manual placement, fully automatic layout, wireframe-zones-then-furniture),
across several workspaces. Taking my own recommended defaults below without waiting for confirmation.

## Stack (empty repo)
- Frontend: Vite + React + TypeScript, SVG floor-plan canvas, state in one `useReducer` store, persisted to localStorage.
- Backend: Node + Express (TypeScript via `tsx`). Every Claude model step goes through **one** function
  `callModel()` in `server/model.ts`, which spawns `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the env. Swapping provider = rewrite that function.
- Audio steps cannot be done by the Claude CLI (no audio I/O). `model_1 translate` (speech → text) uses the
  browser Web Speech API recognition model; `model_4 translate` (text → speech) uses browser `speechSynthesis`.
  Both live behind `src/speech.ts`. A typed-text fallback is offered when recognition is unavailable.

## Representations
| identifier | type | contents | file |
|---|---|---|---|
| room | `Room` | rectangular room width × depth (cm), name | src/types.ts |
| manual_layout | `Layout` (`FurnitureItem[]`) | furniture placed by hand / by voice in Manual mode | src/types.ts, store.ts |
| automatic_layout_1/2 | `Layout` | AI-generated full layout, then edited by human | store.ts |
| scaffolded_layout_1/2 | `Layout` + history | furniture generated from wireframes; earlier rounds kept | store.ts |
| object_/room_/wireframe_/type_speech | transient audio | microphone capture (Web Speech) | src/speech.ts |
| object_command, room_command, wireframe_command, type_text | `string` | transcript, shown editable | components/VoicePanel.tsx |
| object_request | `ObjectRequest` record | category, color, style, size, material, notes | shared/schemas.ts |
| room_request | `RoomRequest` | room purpose, occupants, style, must-have items, notes | shared/schemas.ts |
| wireframe_request | `WireframeRequest` | list of desired zones (type, notes), style | shared/schemas.ts |
| type_request | `TypeRequest` | zoneType (from fixed set) + label | shared/schemas.ts |
| location | `{x,y}` cm | point clicked on floor | store.ts |
| object_candidates | `FurnitureSpec[]` | 4 candidate furniture records (name, category, w, d, color, style, shape) | shared/schemas.ts |
| furniture_options / furniture_choice | rendered SVG thumbnails / chosen one | components/FurnitureIcon.tsx |
| furniture_catalog / catalog_choice | static catalog of FurnitureSpec + thumbnails / picked item | src/catalog.ts |
| furniture_attributes | `FurnitureSpec & {x,y,rotation}`[] | positioned furniture records from model | shared/schemas.ts |
| wireframe_attributes | `ZoneSpec[]` | zones: type, x, y, w, d | shared/schemas.ts |
| generated_wireframes / generated_types | `Zone[]` rectangles + `ZoneType` labels | store.ts |
| drawn_area / drawn_wireframe / drawn_type | rectangle the user dragged / zone made from it / its type | store.ts |
| wireframes_1/2, wireframe_types | merged zone list (editable) | store.ts |
| conversion_request | categorical: density `minimal / standard / full` | components/WireframePanel.tsx |
| furniture_constraints | per-zone record: zone type, bounds, density, room size | src/tools.ts |
| confirmation_text / confirmation_audio | template sentence / spoken | src/tools.ts, speech.ts |
| workspaces / active_workspace / copied_furniture | list of workspaces, selected tab, copied items | store.ts |

## Transformations (process order)
| # | actor op | implementation |
|---|---|---|
| P1 | human specify (click floor → location, hold mic → speech) | Canvas onClick in Manual mode + VoicePanel |
| P1 | model_1 translate | `transcribe()` src/speech.ts |
| P1 | model_2 extract | POST /api/extract/object → `extractObjectRequest` server/prompts.ts |
| P1 | model_3 generate~ | POST /api/generate/candidates → `generateObjectCandidates` |
| P1 | tool translate | `FurnitureIcon` renders candidates into thumbnails (CandidatePanel) |
| P1 | human select | click a thumbnail |
| P1 | tool compose | `placeAt()` src/tools.ts → reducer `addItems` |
| P2 | human select / compose | Catalog panel: click item (catalog_choice), then click/drag onto floor |
| P3 | human specify / model_1 / model_2 extract | Auto mode VoicePanel → /api/extract/room |
| P3 | model_3 generate~ | /api/generate/room-layout |
| P3 | tool translate | `attributesToLayout()` (clamp into room, resolve ids) |
| P3 | human modify | drag / rotate / delete on canvas |
| P4 | specify / translate / extract / generate~ | Wireframe mode VoicePanel → /api/extract/wireframe → /api/generate/wireframes |
| P4 | tool translate | `zoneSpecsToZones()` |
| P5 | human specify (drag rectangle + speak) | Canvas draw in Wireframe mode + VoicePanel |
| P5 | model_1 / model_2 extract | transcribe → /api/extract/type |
| P5 | tool translate / compose | `areaToZone()` + reducer `addZone` |
| P5 | human modify | move/resize zones, change type, delete |
| P6 | human specify (conversion_request) | density buttons + "Convert to furniture" |
| P6 | tool compose | `zonesToConstraints()` |
| P6 | model_3 generate~ | /api/generate/zone-furniture |
| P6 | tool translate | `attributesToLayout()` → scaffolded layout (round kept in history) |
| P6 | human modify | canvas edits |
| P6 | tool translate (loop back) | "Back to wireframes" — returns to the wireframe state (zones unchanged); history of scaffold rounds kept |
| P7 | tool translate | `confirmationText()` |
| P7 | model_4 translate | `speak()` (speechSynthesis) |
| P8 | human select ×2, human compose | workspace tabs; shift-click items → Copy; switch tab → Paste |

## Open choices (defaults taken)
- Model: Claude via CLI; haiku for extract steps, sonnet for generate steps (env overridable).
- Persistence: localStorage. Layout: top workspace tabs, left mode/panel column, center SVG canvas.
- Images: none in the design.
