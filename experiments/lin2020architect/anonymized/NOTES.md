# NOTES — decisions the design did not determine

The design gives only the process structure and the role and medium of each identifier. Its name
("System X"), goal, descriptions, representation descriptions, references and images are all
empty. So everything below except the step order and the types is my choice.

## Domain and meaning of every identifier

| Decision | Choice | Why |
|---|---|---|
| Domain | Interior room planner | A visual + spatial artifact with a collection of visual parts, a single categorical label assigned by a model, catalog matching, and a placement instruction fit furniture planning. I also considered GUI prototyping (screenshot + view bounds + components) and chose the room planner because `r5` is a single label rather than one per element. |
| r1 | Top-down PNG render of the room (data URL), always derived from r2 + r3 | |
| r2 | `Layout`: room width/depth in cm + placed items `{id, assetId, x, y, rotation}` | |
| r3 | Furniture sprites used by the room (top-down SVG + dimensions + category + style) | |
| r4 | Footprints: rotated corners + bounding box per placed item | |
| r5 | Room **style**, one of modern / scandinavian / industrial / bohemian / traditional | |
| r6 | Catalog pieces of that style, ranked | |
| r7_1 / r7_2 | The chosen candidate (P1) / the chosen placed piece (P2) | The versions differ, so I treated them as two kinds of selection |
| r8_1 / r8_2 | Placement `{x, y, rotation}` from click (P1) or drag/fields (P2) | |
| r9 | three.js first-person 3D view of the room | |
| r10 | Scene record `{camera, view, objects with on-screen boxes, log}` | |
| r11 | Freehand sketch (screen points with timestamps) drawn over the 3D view | |
| r12 | Screen-space targets `{x, y, kind: waypoint|look, objectId?}` returned by the model | |
| r13 | The same targets on the floor in cm, found by ray-casting to the floor plane | |
| r14 | The furniture catalog (60 pieces) | |
| r15 / r16 | Picked pieces / a **zone** per pick (sleeping, seating, dining, work, storage, decor) | |
| r17 | Free-text brief (room size, wall preferences) | |
| r18 / r19 | Composed layout / its sprites, loadable as r2/r3 via "Open in planner" | |
| human_1 vs human_2 | human_1 = the designer (Planner + Compose tabs); human_2 = a visitor/client in the Walkthrough tab | The same app serves both; there are no separate accounts |
| Tool instances | tool_1 = geometry engine (extract, screen→floor translate); tool_2 = matcher; tool_3 = layout editor; tool_4 = scene runtime (3D translate, camera execute, compose) | The design reuses tool_1 and tool_4 across processes, so each instance is one module |

## Process triggers and loops

- **tool_1 extract** runs automatically whenever r2/r3 change (it is cheap and deterministic).
- **model_1 assign** runs only when the user clicks "Assess style". After a modify, the label is kept but marked
  stale ("The room changed since this was assessed"), and the user re-runs it. I did not re-call the model on every edit, to avoid a ~6–10 s CLI call after each move.
- **tool_2 match** recomputes whenever the label or the room changes.
- **P1 specify→modify**: hovering shows a ghost (the spatial instruction), and a click commits it immediately. There is no separate confirm step; Undo is the safety net.
- **P2**: clicking a piece selects it and dragging specifies the new place, which is committed on pointer-up. Rotate buttons, R/Shift+R, numeric x/y/rotation fields and Delete/Remove also specify placements. I treat removal as a modify.
- **Loops (P1, P2)**: every modify pushes the previous r2/r3 onto an undo history (max 50, kept in localStorage).
- **P3 loop**: each finished sketch triggers model_2 extract → tool_1 translate → tool_4 execute. When the camera stops, the view is ready for the next sketch. A log of past rounds sits in the scene record panel. "Reset view" re-runs translate from the default camera.
- **P4 → P1/P2**: "Open in planner" commits r18/r19 as the room's r2/r3 (undoable). The design does not connect process 4 to the others. I added this as the natural hand-off and it adds no transformation.

## Model prompts and validation (`server/model.ts`)

- Provider: `callModel(prompt, {images})` spawns `claude -p --output-format json --max-turns N`, with `CLAUDECODE` removed from the env.
  Images are written to `.tmp/*.png` and listed in the prompt, and the call uses `--allowedTools Read --add-dir .tmp` so Claude can view them. Temp files are deleted afterwards. The timeout is 180 s.
- **model_1 assign prompt**: "You are an interior designer…" plus the room size, a list of pieces with category, colour and extent, and the
  top-down render. It asks for JSON `{"style", "reason"}`. **Validation**: the style must be one of the five labels
  (case-insensitive), and a bad output is retried once. The reason is shown next to the label.
- **model_2 extract prompt**: view size, visible objects with screen boxes (from r10), the sketch reduced to ≤24 points, and
  interpretation rules: a path along the floor → ordered waypoints (≤6); a circle or tap on an object → a waypoint in front of it plus a look target;
  arrows → turn or walk. Plus the current view image. It asks for JSON `{"targets", "interpretation"}`. **Validation**: numeric
  coordinates clamped to the view, kind forced to waypoint/look, unknown object ids dropped, at most 8 targets, at least 1 required, one retry.
- JSON is pulled from fenced or bare replies (`parseJson`).

## Deterministic tool details

- Match ranking: only the labelled style. Pieces that have a free spot in the room (grid search at 0°/90°) score +2, and categories not yet in the room score +1.
  Pieces that don't fit are shown faded with "no free spot" but can still be chosen.
- Modify clamps pieces inside the room and allows overlaps (the ghost turns red when a non-rug piece overlaps another non-rug piece or leaves the room). Rugs go to the bottom of the draw order.
- Screen→floor: a pinhole camera with a 70° vertical FOV, fixed pitch −0.28 rad, and eye height 160 cm. Waypoints are clamped 30 cm from the walls.
  Targets on a known object use that object's floor centre (for look targets). Points above the horizon are pushed far along the ray.
- Execute: turn toward each waypoint, walk at 8 cm/frame, then turn to face the look target. There is no collision handling.
- Compose: the room size comes from the brief by regex (`5 x 4 m`, `450 by 380 cm`). Without one, it is sized from the picks' area ×3.2.
  Wall preferences come from "<zone or category> … north/south/east/west/left/right/top/bottom/front/back". Default walls are
  sleeping→north, seating→south, dining→east, work→west, storage→east, decor→north. Wall pieces line up along their wall from its middle outward, with their backs to the wall.
  Rugs and tables go about 1.5 m inward from the zone's pieces, and chairs go around the zone's table (backs away from it). Anything that doesn't fit is skipped and listed in the notes.

## Layout, styling, interaction

- Three tabs: **Planner** (P1+P2), **Walkthrough** (P3), **Compose** (P4). Undo and "Load sample room" sit in the header.
- Planner: the plan canvas sits on the left at up to 760×600 px, with north up. The right sidebar holds the style label card (with reason and stale warning), a 3-column candidate gallery, and a selected-piece panel. A "Show extracted footprints" toggle draws r4 as dashed outlines.
- Walkthrough: a 760×470 3D view with the sketch overlay (pink stroke; blue numbered waypoints and an orange look marker). The sidebar has a minimap (r1 with the camera, path and floor targets) and the scene record (camera, visible objects, log).
  The status overlay shows "Interpreting sketch…" / "Moving…", and errors show a Retry button.
- Compose: a catalog grid with a style filter (click adds a pick, and the same piece can be added several times with a count badge). The sidebar holds a picks list with a zone menu each (default guessed from category), the brief text area, and a composed preview with notes.
- Visual style: a warm neutral background, white cards, blue (#1d6fd6) primary colour, and the system font.
- Furniture art: 12 categories × 5 styles drawn procedurally as SVG, each style with its own palette, corner radius and scale. The 3D view uses simple box/sphere primitives and the r1 render as the floor texture (rugs show only through the texture).
- Starting state: a sample Scandinavian-ish living room with one modern coffee table, so the style call has something to judge.

## Stack and data

- Vite + React 19 + TypeScript, three.js, Express 5 run with tsx, Vitest, and playwright-core (dev only, used for my browser walkthrough).
- Persistence: localStorage only (room + undo history). There is no database and no image upload.
- Units are cm for space, degrees for item rotation, and radians for camera yaw. The plan origin is top-left and north is up.

## Verification

- `npm run typecheck`: clean. `npm test`: 11 tests pass. `npm run build`: succeeds (with Vite's large-chunk warning for three.js).
- I drove all four processes in headless Chromium against the real server and CLI:
  - Assess style → "scandinavian" with a reason.
  - Picked a candidate and placed it by click.
  - Dragged the plant.
  - Sketched a path in the walkthrough: the model returned 3 waypoints and the camera walked them.
  - Composed an 8-piece room from a brief and opened it in the planner.
- Every transformation was reachable. The only console error was a missing favicon (404).

## Did the design remind me of a published system?

Not of one specific system. I did not recognise the expressions as a particular paper, and the design gave no name, goal or references.
The choice of domain and several details came from general knowledge of research areas, not from the design:

- **Interior layout synthesis and furniture recommendation** (e.g. Merrell et al. 2011 "Interactive furniture layout using
  interior design guidelines", Yu et al. 2011 "Make it home"). This shaped the room-planner reading, the style-matched furniture
  suggestions, and the rule-based "against a wall, chairs around a table" composer.
- **Sketch- and gesture-based navigation of 3D scenes** (e.g. path-drawing navigation such as Igarashi et al. 1998 "Path drawing
  for 3D walkthrough"). This shaped my reading of process 3 as "draw on the view → waypoints → ray-cast to the floor → walk the camera".
- **GUI reverse-engineering and component retrieval** (e.g. Rewire, Swearngin et al. 2018; GUIFetch). This was the alternative reading
  I considered and rejected. It influenced nothing in the final build except the general extract → classify → match → replace pattern of process 1.

None of these defined the steps. The steps, their order, and which actor does what come only from `design.json`.
