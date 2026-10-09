# PLAN — System X

The design names no goal, description, or representation contents. Only the types and the
process structure are given, so the domain is my own interpretation (see "Interpretation").
Per the experiment instructions, the plan is not confirmed with anyone; I take my
recommended defaults and continue.

## Interpretation

The structure fits an **interior room planner**:

- `r1` is a rendered (visual) image of a room, `r2` its spatial layout, `r3` the furniture images it uses.
- A model assigns **one** categorical label to the whole room (`r5`, not a collection), so it is a room-level
  label: the interior **style**. A tool then matches catalog furniture of that style (`r6*`),
  the human picks one piece and places it, and a tool modifies the room.
- Process 2 is direct manipulation: select a placed piece, specify a new placement, and the tool modifies the room.
- Process 3 translates the plan into a 3D walkthrough (`r9`) plus a scene record (`r10`). A second
  human (the client) sketches over the 3D view (`r11`), a model extracts intended waypoints from the
  sketch (`r12*`), the geometry tool translates them from screen to floor coordinates (`r13*`), and the
  runtime tool executes the camera move.
- Process 4 composes a new room from catalog images: select pieces, label each with a zone, write a brief,
  and a deterministic tool composes a layout (`r18`) with its images (`r19*`).

Tool instances are kept as modules: `tool_1` = geometry engine (extract, translate), `tool_2` = catalog matcher,
`tool_3` = layout editor (modify), `tool_4` = scene runtime (translate, execute, compose).

## Stack (empty repo → minimal stack)

- Vite + React + TypeScript frontend; three.js for the 3D walkthrough.
- Express + TypeScript (run with tsx) backend that hosts the model calls.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed from env),
  behind the single function `callModel()` in `server/model.ts`.
- Vitest for unit tests of the deterministic tools.
- Persistence: localStorage (current room + undo history). No database.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 room render | artifact visual | PNG data URL of the top-down plan rendering | `src/tools/render.ts` (`renderRoom`) |
| r2 layout | artifact spatial | `Layout {room:{width,depth}, items:[{id,assetId,x,y,rotation}]}` (cm, degrees) | `src/types.ts` |
| r3 furniture sprites | artifact visual* | `Asset[]` (top-down SVG + dimensions, category, style) used by the room | `src/types.ts`, `src/catalog.ts` |
| r4 footprints | artifact spatial* | `Footprint[]` rotated rectangles (corners + bbox) per placed item | `src/tools/geometry.ts` |
| r5 style label | label categorical | one of `modern, scandinavian, industrial, bohemian, traditional` (validated) | `server/model.ts` prompts, `src/types.ts` |
| r6 candidates | artifact visual* | catalog `Asset[]` ranked for the style and free space | `src/tools/match.ts` |
| r7_1 selected candidate | selection visual | asset id chosen from r6 | `src/App.tsx` state |
| r7_2 selected piece | selection visual | placed item id chosen on the plan | `src/App.tsx` state |
| r8 placement | instruction spatial | `{x,y,rotation}` given by clicking/dragging on the plan | `src/components/PlanCanvas.tsx` |
| r9 3D view | artifact visual | three.js canvas rendering of the room | `src/components/Walkthrough.tsx` |
| r10 scene record | artifact record | `{camera, objects:[{id,name,category,screenBox}], log}` | `src/tools/runtime.ts` |
| r11 sketch | artifact spatial | stroke points over the 3D view in screen px | `Walkthrough.tsx` |
| r12 screen targets | artifact spatial* | `{x,y,kind:'waypoint'|'look'}` in screen px (model output, validated) | `server/model.ts` |
| r13 floor targets | artifact spatial* | same targets as floor coordinates in cm (raycast) | `src/tools/geometry.ts` |
| r14 catalog gallery | artifact visual* | all catalog assets | `src/catalog.ts` |
| r15 picks | selection visual* | chosen asset ids | `src/components/Composer.tsx` |
| r16 zones | label categorical* | one zone per pick: `sleeping, seating, dining, work, storage, decor` | `Composer.tsx` |
| r17 brief | instruction language | free text, e.g. "5 by 4 m studio, bed on the north wall" | `Composer.tsx` |
| r18 composed layout | artifact spatial | `Layout` | `src/tools/runtime.ts` (`compose`) |
| r19 composed sprites | artifact visual* | `Asset[]` used in r18 | `src/tools/runtime.ts` |

## Transformations

| process | step | code |
|---|---|---|
| 1, 2 | `[tool_1 extract]` r2+r3 → r4 | `extractFootprints()` in `src/tools/geometry.ts` (runs whenever layout changes) |
| 1 | `[model_1 assign]` r1+r2+r3+r4 → r5 | `POST /api/assign-style` → `assignStyle()` in `server/model.ts` |
| 1 | `[tool_2 match]` r4+r5 → r6 | `matchCandidates()` in `src/tools/match.ts` |
| 1 | `[human_1 select]` r6 → r7_1 | click a card in the candidate gallery (`src/components/Planner.tsx`) |
| 1 | `[human_1 specify]` → r8_1 | click/drag a ghost on the plan (`PlanCanvas.tsx`), R to rotate |
| 1 | `[tool_3 modify]` → r1,r2,r3 | `placeAsset()` in `src/tools/modify.ts`, then re-render r1 |
| 2 | `[human_1 select]` r4 → r7_2 | click a piece on the plan |
| 2 | `[human_1 specify]` → r8_2 | drag the piece / rotate buttons / number fields |
| 2 | `[tool_3 modify]` | `moveItem()` / `removeItem()` in `src/tools/modify.ts` |
| 3 | `[tool_4 translate]` r2+r1 → r9+r10 | `buildScene()` + `sceneRecord()` in `src/tools/runtime.ts` |
| 3 | `[human_2 interact]` → r11 | sketch over the 3D view (`Walkthrough.tsx`) |
| 3 | `[model_2 extract]` r10+r11 (+r9 image) → r12 | `POST /api/extract-targets` → `extractTargets()` in `server/model.ts` |
| 3 | `[tool_1 translate]` r12 → r13 | `screenToFloor()` in `src/tools/geometry.ts` |
| 3 | `[tool_4 execute]` r13 → r9,r10 | `executeCameraPath()` in `src/tools/runtime.ts` |
| 4 | `[human_1 select]` r14 → r15 | toggle cards in the catalog gallery (`Composer.tsx`) |
| 4 | `[human_1 assign]` → r16 | zone dropdown per pick |
| 4 | `[human_1 specify]` → r17 | brief text area |
| 4 | `[tool_4 compose]` → r18+r19 | `compose()` in `src/tools/runtime.ts`; "Open in planner" loads them as r2/r3 |

## Images

The design lists no images.

## Open choices (defaults taken)

- Domain: interior room planner (above).
- Layout: three tabs — Planner (processes 1+2), Walkthrough (process 3), Compose (process 4).
- Model inputs: room render (r1) and 3D view (r9) are saved as temporary PNG files that Claude may Read; the text prompt carries the structured data.
- Persistence: localStorage; undo history for the modify loop.
- Catalog: 60 procedurally drawn SVG furniture pieces (12 categories × 5 styles), no network assets.
