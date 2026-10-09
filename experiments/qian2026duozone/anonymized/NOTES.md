# NOTES — decisions the design did not determine

`design.json` has five processes. It has no goal, no system or process descriptions, no representation
descriptions, no references and no images. Identifiers are opaque (`r1` … `r22`). So everything below
except the *shape* of the processes (roles, media, actors, operations, ordering, versions and
connections) was my choice.

## Domain and overall interpretation

- **Domain: room or furniture layout planning, in a top-down floor plan.** I inferred this from the media.
  Almost every artifact is `spatial`. A collection of spatial assets (r3) comes paired with a collection
  of records (r4), which reads as a catalog. There is a `record` instruction (r5), which reads as a spec.
  The model *selects* and scores, then *assigns*. One tool (tool_1) *translates*, *modifies* and
  *evaluates* spatial artifacts, which reads as a scene engine. There is a manual place-and-gesture loop
  (process 4), and human-drawn spatial regions are evaluated into a *visual* evaluation (process 5).
  Another domain (3D scene authoring, AR placement, game-level design, map annotation) would fit the
  shape just as well.
- **2D top-down, not 3D.** A 2D plan in SVG makes direct manipulation (select, drag, draw regions)
  reliable without a 3D library.
- **Processes become two modes (tabs).** Processes 1–3 are the "AI layout" tab and processes 4–5 are
  the "Manual layout" tab. Processes 2 and 4 only share r3 (the catalog), so the two tabs share the
  catalog and nothing else. I did not add a bridge between the modes, such as "send the AI layout to
  manual", because the design has no such step. Both tabs stay mounted, so switching keeps their state.

## Representations (content I chose)

| id | chosen meaning |
| --- | --- |
| r1 | Spoken request, captured live by the browser's microphone. Not stored as an audio file. |
| r2 | Free-text room request in an editable textarea. Speech is appended to existing text. |
| r3 | Catalog footprints: width, depth, shape (rect/round), colour. 30 hand-written assets in `shared/catalog.ts`. |
| r4 | Catalog records: name, category (10 fixed categories), styles, tags, price. |
| r5 | Room spec: width, depth (cm), room type, style, budget, minimum walkway, openings (door/window, wall, offset, width). |
| r6 | Selected categories, shown as chips. |
| r7 | Candidate pool: assets × quantity (stepper per asset, max 8), expanded into numbered pieces (`chair-arm#2`). |
| r8 / r9 | One record per candidate: include (bool) = r8, score 0–1 = r9, plus a one-sentence reason. Shown as a list with ✓/✕ and a score bar. |
| r10 | Feasibility table: piece, category, size, area, % of floor, fits (any orientation), score, cumulative %, price. Plus a verdict (≤35% comfortable, ≤50% tight, else overcrowded) and issues (does not fit, over budget). Rugs count as 0 area. |
| r11 | A fixed-template text prompt, shown read-only. |
| r12 | Layout plan: per piece centre x, y (cm), rotation ∈ {0, 90, 180, 270}, rationale, plus an overall summary. |
| r13 | Placed items (snapped to a 5 cm grid, clamped inside the room). |
| r14 / r16 | Scene = room + openings + items. Every edit makes a new version in a version strip: `r14_n` for human drags, `r16_n` for tool operations. You can revert to a version or compare with one (shown as a dashed ghost). |
| r15 | Selected scene pieces (click, shift-click). |
| r17 | Room shell openings (doors and windows) in manual mode, from three preset shells. |
| r18 | Library selection (multi-select). It clears after placing. |
| r19 | Manually placed pieces. |
| r20 | Gesture: move (drag, arrow keys ±5 cm, shift ±50 cm), rotate (R / shift-R, button), delete. |
| r21 | Rectangular keep-clear zones, drawn by dragging. |
| r22 | Conflict overlay: red hatched intersection areas plus a list. Conflict kinds are overlap, zone, door swing and out of bounds. Rugs may overlap anything. |

## Operations

- **tool_2 translate (speech-to-text):** the Web Speech API. No API key was available and no local
  whisper or ffmpeg was installed. Speech is transcribed live, with interim text shown.
- **human select → r6 / human specify → r7:** category chips, then quantity steppers. The candidate pool
  is derived live from the quantities and the chosen categories.
- **model select:** server prompt that lists r2, r5, r7 and the r4 metadata. Output is validated with
  zod. Unknown ids are dropped, duplicates are removed, scores are clamped to [0, 1], and candidates the
  model skipped are recorded as excluded. Triggered by a button, with "Choose again" for regeneration.
  If r2, r5 or r7 change afterwards, the result is marked stale and "Arrange" is disabled.
- **tool_3 evaluate / compose:** pure functions, recomputed automatically whenever their inputs change.
  r4 is consumed in evaluate (names and prices are copied into the table), which matches the design
  dropping r4 after this step.
- **model assign:** the prompt is exactly r11, with a separate system prompt ("space planner"). Output
  is validated, and placements are filtered to the included ids. Has "Arrange again".
- **tool_3 execute:** snap, normalise rotations, clamp, and drop unknown or duplicate ids. Warns when a
  piece had to be moved more than 5 cm or was not placed.
- **tool_1 translate:** composes the room shell and the items into a scene, then renders it.
- **tool_1 modify (process 2/3):** the design has only "human select → tool modify", so I exposed the
  operation as toolbar buttons that act on the selection: Rotate 90°, Snap to wall (back to the nearest
  wall), Align row, Align column, Remove. The choice of operation is folded into the select step's
  affordance.
- **human modify (process 3):** dragging pieces directly.
- **tool_1 modify (process 4 loop):** applies gestures with grid snapping and room clamping.
- **tool_1 evaluate (process 5):** live while the "Show conflict overlay" checkbox is on.
- **tool_1 modify (process 5):** first slides each blocked door along its wall to the nearest free offset
  (this is why r17 changes to r17_2). Then it repeatedly pushes the smaller piece of each conflict out
  along the shortest in-room direction, for up to 60 iterations. Zones are never changed (r21_1 is kept).
  Undo and a dashed "previous version" overlay let you compare r19_1 with r19_2.

## Model prompts

- Select (system): "You are an interior designer choosing furniture for a room. Answer only with the
  requested JSON." User prompt: the request, room spec, candidate lines with r4 metadata, and the
  instruction to decide on every candidate, aiming for ≤ ~40% floor coverage. See `server/operations.ts`.
- Assign (system): "You are a space planner …". User prompt is r11 (`composeLayoutPrompt` in
  `shared/tools.ts`). It explains the coordinate system, the rotation convention (front faces south at 0°,
  clockwise), door-swing clearance, walkways, no overlaps except rugs, and that every piece must be placed.
- Both use `--json-schema` (generated from zod with `z.toJSONSchema`, with `$schema` stripped because the
  CLI rejects the draft-2020-12 URI) and `--tools ""`. They read `structured_output` from the JSON
  envelope and fall back to parsing JSON out of `result`.

## Data formats and conventions

- Units are cm. The origin is the north-west corner, x goes east and y goes south. Item positions are
  centres. Zones and rects use the top-left corner.
- Rotations are clockwise multiples of 90°. The front edge is drawn as a dark line.
- Door clearance is a square as deep as the door is wide. The hinge is at the wall start and the door
  swings inward. Windows have a nominal 20 cm clearance that is not used in conflict checks.

## Libraries and stack

Vite + React 19 + TypeScript (UI), Express 5 run with tsx (API), zod 4 (validation and JSON Schema),
vitest (tests), concurrently (dev). No state library. State is in React `useState`/`useMemo`, in memory,
with no persistence. Rendering is plain SVG, with no canvas or 3D library.

## Layout and styling

A warm off-white palette with a single blue accent. The AI tab has a left column of numbered, collapsible
step cards. Each card shows the design ids it implements (e.g. "r10 · tool evaluate"). The floor plan
sits to the right, with a toolbar above and a version strip below. The manual tab has the library on the
left, the plan in the centre, and zones / check / resolve on the right. The plan has a 50 cm grid and
dimension labels.

## Verification

- `npm run typecheck`, `npm run build` and `npm test` (7 tests) pass.
- A live end-to-end run of process 2 through the real CLI (`tests/e2e.manual.ts`) worked. The model kept
  7 of 8 candidates and placed all of them, with no conflicts.
- A headless browser walk-through reached every transformation: typed request → choose → table → prompt
  → arrange → select + rotate → drag → snap (versions r14_1, r16_1, r14_2, r16_2). In manual mode:
  place → draw zone → overlay shows zone and door conflicts → resolve (moved the sofa, slid door1, no
  conflicts left).
- Not verified automatically: speech input (r1 → r2). It needs a real microphone and a browser with the
  Web Speech API. Headless Chromium has no speech service.

## Did the design remind me of a published system?

Not of one specific system with confidence. The pipeline in process 2 (choose objects with a model,
compute a feasibility table, compose a prompt, have the model assign positions, execute that into a
scene) resembles **LLM-based layout-generation work**, such as *LayoutGPT* (Feng et al., 2023), which
has LLMs emit CSS-like furniture layouts, and *Holodeck* (Yang et al., 2024), which selects assets, has an
LLM produce spatial relations or constraints, and solves them into 3D rooms. The voice front end and the
direct-manipulation editing also suggest voice-driven VR or AR scene-authoring systems. I could not pin
the design to one paper.

Choices that came from that background knowledge rather than from the design:

- The **interior and furniture domain** itself, and treating r3/r4 as an asset catalog with footprints
  and metadata, as in Holodeck-style asset retrieval.
- Asking the model in **assign** for numeric coordinates and rotations, with the room and the pieces
  spelled out in the prompt (LayoutGPT-style numeric layout output), and doing the deterministic
  "execute" as clamping and snapping.
- Treating **evaluate** as floor coverage and fit checks, and treating conflicts as overlap and
  door-swing collisions.

Everything else (the specific UI, the keep-clear zones, door sliding as the r17 modification, the
version strip, the prompts and the catalog contents) was my own choice for this design's shape.
