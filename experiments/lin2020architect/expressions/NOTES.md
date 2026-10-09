# NOTES — decisions the design did not determine

`design.json` contains only the four expressions. It has no goal, no process names or descriptions, no representation descriptions, no references and no images. Everything below was my choice.

## Overall interpretation
- **What the system is.** A mixed-reality authoring and play tool. A camera frame of a physical room is segmented into surfaces ("planes"). Virtual *proxies* (game objects) are anchored to those surfaces to form a `virtual_scene`. The scene is then played, with a vision model tracking the physical objects. Process 4 builds custom proxy libraries. I inferred this from the identifiers (`camera_feed`, `planes`, `proxy_library`, `player_view`, `game_state`, `object_poses`, `poly_assets`, `sandbox_scene`).
- **One app, four modes** (tabs): Author · assisted = P1, Author · manual = P2, Play = P3, Library builder = P4. P1, P2 and P3 share `camera_feed`, `virtual_scene` and `proxy_library` (shown in the left column). The design lists P1→P2→P3 connections but no triggers, so the user switches modes freely.
- **P4 → P1/P2 link.** The design keeps `custom_proxy_library_1` separate from `proxy_library_1` and connects P4 to nothing. I added a "Use as proxy library" button and a library dropdown, so a composed library can become the active `proxy_library`. This shares state but adds no step to any process.

## Representations (formats)
- `camera_feed`: a JPEG data URL, at most 640 px wide, plus its size and source. Sources are the **synthetic sample room** (the default, drawn on a canvas so the app works without a camera), the **webcam** (getUserMedia, with a "Capture frame" button) or an **uploaded photo**. Authoring works on a still frame. In Play, each tap grabs a fresh frame if the webcam is live.
- `planes`: grid-based regions (80×60 cells), each with a bbox, area, mean colour, a guessed orientation (horizontal/vertical) and a cell mask. IDs are `plane_N`, largest first.
- `object_class`: one value from a fixed set: table, chair, sofa, bed, floor, wall, shelf, box, door, window, screen, other. The server enforces the set; any other value becomes `other`.
- Proxy assets: inline SVG "low-poly" sprites (flat-shaded polygons) with `fits` (the object classes they can stand in for), `behaviour` (collect / hazard / goal / decor) and `points`. The default library has 14 fantasy items. The P4 catalogue (`poly_assets`) has 18 uncategorised sprites. All art is drawn in code, with no external downloads.
- `placement`: centre x/y in normalised frame coordinates, scale as a fraction of frame width, rotation in degrees, and `planeId`.
- `virtual_scene`: a list of placed proxies with a version counter. It persists in localStorage, and Undo/Clear keep a history of up to 50 earlier versions.
- `game_state`: a record of entities (proxies turned into game objects, each with an optional anchor to a tracked physical object), last tracks, turn, score, lives (3), collected IDs, status and an event log.
- `player_action`: the normalised tap position plus a timestamp.
- `object_boxes`: `{label, x, y, w, h}` normalised, at most 12. They are validated: clamped to the frame, with degenerate boxes dropped.
- `object_poses`: box centre and size, a persistent `trackId` from greedy IoU and label association with the previous turn, and motion `dx/dy`.
- `theme`: free text. It names the library and picks the sandbox palette (keyword table for space, forest, ocean, halloween and desert; otherwise a hue hashed from the text).
- `sandbox_scene`: the synthetic room redrawn in the theme palette, with each composed asset placed on the room surface that matches its category.

## Tool steps (deterministic algorithms)
- **tool_1 extract (planes).** Computes average colour per grid cell, applies an edge-preserving 3×3 smoothing, then grows regions against a running mean (RGB distance ≤ 16). It drops regions under 0.4% of the frame and 1-cell slivers, and keeps at most 16. Orientation is guessed from aspect ratio and vertical position. This runs **in the browser**, not on the server as PLAN.md said, which avoids an image-decoding dependency. It is a colour-segmentation heuristic, not real 3D plane detection; with a webcam, results depend on lighting.
- **tool_2 match.** Ranks library items by position of the class in `fits`, with fallback to items that fit `other`, plus a small bonus when the plane's orientation matches.
- **tool_3 modify.** Appends a placed proxy to `virtual_scene` and bumps the version.
- **tool_1 translate.** Converts boxes to centre and size, and associates tracks across turns.
- **tool_4 translate.** Turns `virtual_scene` into game entities. `player_view` is the camera frame with live entities drawn over it and, optionally, the tracked boxes.
- **tool_4 execute** (game rules I invented):
  - Proxies anchor to the smallest tracked physical object under them and move with it.
  - A tap that lands on a proxy **and** on a detected physical object triggers the proxy's behaviour: collect = +points and removal; hazard = −1 life; goal = win, but only once every collectable is collected; decor = nothing.
  - A tap on a proxy with no physical object under it does nothing and explains why.
  - The game is won at the goal, or by collecting everything when the scene has no goal. It is lost at 0 lives.
- **tool_4 compose.** Behaviour follows category: chair/door = goal, floor = hazard, wall/window = decor, everything else = collect. Collect points come from a hash (10–50).

## Model steps (prompts)
Both go through `callModel()` in `server/model.ts`. It writes images to a temp directory and runs `claude -p "<prompt + image paths>" --output-format json --allowedTools Read` with `CLAUDECODE` removed. Then it parses `result` and pulls out the first JSON object.
- **model_1 assign** (`server/steps.ts`). Input: the frame with the focus plane outlined by a thick magenta rectangle, plus the plane's bbox, orientation and colour. The prompt asks for exactly one class from the fixed list, returned as JSON `{class, confidence, reason}`.
- **model_2 extract.** Input: the current frame, the tap position, the turn and the score. The prompt asks for up to 12 physical objects, always including the one under the tap, returned as `{"objects":[{label,x,y,w,h}]}` normalised.
- Neither step is marked `~` in the design. So there is no regenerate button, only **Retry** on error. Loading states are a spinner for classification and a pulsing tap marker for detection.

## Interaction details
- **What triggers P1.** The design has no human selection before `model_1 assign`, so the system picks the **focus plane**: the largest plane that has no proxy and was not skipped. It is classified automatically as soon as it becomes the focus. After each placement the loop moves to the next plane. "Skip this plane" and "Revisit skipped planes" control the loop. Classifications are cached per frame.
- **human_1 select.** Clicking a recommendation card spawns a semi-transparent ghost at the plane's centre.
- **human_1 specify.** Drag to move, mouse wheel or slider to scale, slider to rotate, then **Place proxy**. In P1 the ghost cannot leave the focus plane. In P2 it snaps to whichever plane is under the pointer, or the nearest one within 3 cells. Positions off every plane are rejected.
- **human_2 interact.** A tap or click on the player view. Taps are ignored while a detection is running.
- **P4.** Multi-select toggle grid, one category `<select>` per selected asset (required), a theme text field (required), then **Compose library**. Saved libraries are listed and can be reopened or deleted.

## Layout and styling
- Dark UI with the system font, a purple accent (#7b5ce0) and magenta (#ff00ff) for focus/selection.
- Header with mode tabs. A 240 px left column holds the camera and library pickers. The stage is an SVG with the frame and overlays, next to a 340 px side panel with numbered step sections. The layout stacks into one column below 1000 px.
- Planes are drawn as low-opacity coloured cell masks with dashed bboxes and `P#` tags. The focus plane is solid magenta. Tracked objects are cyan dashed boxes labelled `label · obj_N`.

## Libraries and stack
- Vite 6 + React 19 + TypeScript, Express 5 run with `tsx`, Vitest for unit tests, and Playwright (dev only) for the e2e walkthrough. No 3D engine, no state library, no CSS framework.

## Verification performed
- `npm run typecheck`: clean.
- `npm test`: 6 tests pass (planes, match, tracking and engine, compose, output validation).
- `npm run build`: succeeds.
- `scripts/e2e.mjs` against `npm start`: every transformation in all four processes was reached in the running app with real CLI model calls. Classification took about 5 s and detection about 9 s. Screenshots are in `screenshots/`.

## Did the design remind me of a published system?
Yes, loosely. I did not recognise one exact system with certainty. The **P1 pattern** (detect physical surfaces and objects, classify them, recommend virtual objects that can *substitute* for them, place them) reminded me of **Substitutional Reality** (Simeone et al., CHI 2015) and **Annexing Reality** (Hettiarachchi & Wigdor, CHI 2016). Both map physical objects to matching virtual proxies. The **P3 pattern** (detect objects per frame → convert to poses → game engine) reminded me of **TransforMR** (Kari et al., ISMAR 2021), which detects objects and their poses and swaps in virtual stand-ins. The identifier `poly_assets` made me think of **Google Poly**, the low-poly 3D asset library that AR prototyping tools often drew on.

Choices that came from that background knowledge rather than from the design:
- Reading "proxy" as a virtual object that stands in for a physical one, and giving each proxy a `fits` list of physical object classes that tool_2 matches against.
- Making proxies **anchor to and move with** tracked physical objects in `tool_4 execute`, and requiring a physical object under a touched proxy. This follows the "physical object as haptic/real proxy" idea.
- Drawing the asset catalogue in a flat-shaded **low-poly** style (from the Poly association).
- Treating `planes` as surfaces extracted from the camera image, a stand-in for AR plane detection.

Everything else came from the identifiers and my own defaults: the game rules, the category set, the prompts, the UI layout, the synthetic sample room, and theme-driven palettes.
