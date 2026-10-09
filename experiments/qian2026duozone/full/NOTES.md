# NOTES — decisions the design did not determine

The design fixed the processes, actors, representations, and their one-line descriptions. Everything
below is my choice.

## Platform and stack
- **No real XR runtime.** "XR space" is a front-facing virtual wall (320 × 170 cm, eye/gaze point at
  (160, 80)), rendered in the browser with CSS 3D perspective. Free windows and zones get a yaw of up to
  ±18° toward the user; that is my reading of "reorients". WebXR / three.js was rejected as too heavy
  for a prototype you need to be able to run and test on a desktop.
- **Backend:** Node ≥ 20, `node:http`, no npm dependencies. **Frontend:** vanilla ES modules, no build
  step, no framework.
- **Model provider:** Claude Code CLI via `callModel()` in `src/model.mjs`, using `--json-schema` for
  structured output, `--tools ""` so it only generates text, and the prompt on stdin. Default model is
  whatever the CLI picks; override with `CLAUDE_MODEL`. Timeout is 180 s.
- **Persistence:** browser `localStorage` (one key, `systemx.v1`). The server is stateless.
- **Tests:** `node --test` unit tests for tool_1 and tool_3, plus a scripted Playwright walkthrough I ran
  once from outside the repo. Its screenshots are in `docs/screenshots/`.

## Data formats
- **App catalog** (`catalog.js`): 18 fixed apps with id, name, emoji icon, and preferred aspect ratio.
  `recommended_apps` is categorical, so it is restricted to this set in code: the JSON-schema enum, then
  filtering, deduping, and clamping relevance to [0, 1].
- **zone_templates:** 6 templates (Single, Two columns, Three columns, 2 × 2 grid, Main + side stack,
  Two rows), with cells stored as fractions of the zone. Process 2 and process 4 use the same template
  list (the design's shared `zone_templates`).
- **Zone:** `{id, kind: 'arrangement'|'recommendation', templateId, x, y, w, h, yaw, cells[], confirmed?}`.
  **Window:** `{id, app, x, y, w, h, yaw, zoneId, cellId}`. **Occlusion zone:** `{id, x, y, w, h}`.
  Units are cm.
- **interaction_logs:** `{app, launches, minutes, lastCell: 'center'|'periphery', context}`. They start
  from 8 invented sample records and are updated automatically when you launch, place, or confirm
  windows. They are visible (read-only) in a collapsible table.
- **layout_constraints:** min cell width/height, max zone width/height, reach radius, and cell gap,
  editable in a form. Defaults: 25, 20, 180, 110, 150, 2 cm.
- **cost_matrix:** `{apps[], cells[] (keys "zoneId/cellId"), rows[app][cell]}`.
- **app_assignments:** `{ "zoneId/cellId": appId }`.
- **app_decisions:** per proposed window, `'keep' | 'remove' | {swap: appId}`.

## Algorithms (tool_3 and tool_1)
- **Cost function** (my own): `distance-to-gaze / reach × importance + 0.35·|log(cell aspect / app aspect)|
  + 1 if the cell is under minimum size + habit term`. Importance is 0.4 + relevance + 0.4 × usage
  frequency from the logs. The habit term favours placing an app centrally or peripherally, matching its
  log.
- **Assignment repair:** model output is validated (known cells and apps, one-to-one). Invalid entries
  are dropped, and empty cells are filled greedily by lowest cost. The repairs are listed in the UI.
- **Optimizer** (`optimizeZones`):
  - Cell split ratios are proportional to the relevance of each cell's app (columns grouped by rx), with
    minimum sizes enforced.
  - Zone size scales with mean relevance, within the min/max limits.
  - The most relevant zone moves halfway toward the gaze point.
  - Overlaps are resolved by the smallest feasible translation.
  - Zones are clamped to the space and the reach radius.
  - When reach and no-overlap conflict, no-overlap wins, then zones shrink toward minimum size.
- **Obstacles (deviation to note):** the optimizer also gets the existing Arrangement Zones and
  occlusion areas, so the proposal doesn't land on top of them. The design's state before
  `[tool_3 execute]` doesn't list them. I added them as an input because without them proposals visibly
  overlapped manual zones. The final occlusion check still happens in `[tool_1 modify]` on confirm.
- **Snapping:** a dropped window snaps into the cell under the pointer. Dropping on an occupied cell
  swaps the two windows. Dropping outside any cell leaves the window free.
- **Push-aside:** the smallest of four axis-aligned moves that clears the occlusion area and stays in
  the space. A snapped window moves its whole zone.
- **Commit:** confirming replaces all Recommendation Zones with the proposal's zones. An app that is
  already open is moved into its cell rather than duplicated.

## Interaction and UI
- Three-column layout: a left control panel with two tabs (Manual arrangement = processes 4/5, AI
  workspace = processes 1–3), the XR space in the centre, and an inspector on the right (pipeline
  stepper, outputs, review).
- Dark theme. Arrangement Zones are blue and solid; Recommendation Zones are purple and dashed (solid
  once confirmed); proposals are yellow and dashed "ghosts"; clear areas are green, dashed and hatched.
  A dashed circle shows the reach limit and a ring shows the gaze point.
- Template selection uses multi-select chips with mini SVG previews. Each selected template gets a
  "＋ template" button; you then click in the space to place one zone (Esc cancels).
- Zones move by their header bar and resize by a corner handle. Free windows move by the title bar and
  resize by a corner handle. The app launcher toggles windows (at most one window per app).
- Overlap warning: red glow on the clear area and the intruder, plus a red banner while dragging.
  Intruders are moved aside on drop, and a green toast confirms it.
- Pipeline: run step by step from the client so each stage shows progress (spinner → check) with an
  actor badge (model / tool_3 / tool_1). Relevance appears as bars with the model's reasons; the cost
  matrix as a heat table with the chosen assignments outlined; the assignment prompt is shown verbatim.
  On failure there is Retry, and Regenerate reruns the whole pipeline.
- Process 3: "Edit layout" makes suggested_workspace_2 as a copy of v1. In it you can drag ghost
  windows between cells, move or resize ghost zones, and change the app via a dropdown in the window
  title. v1/v2 tabs let you compare, and "Revert to AI proposal" drops v2. Confirm commits whichever
  version is selected.
- Voice: a 🎤 toggle uses `SpeechRecognition` with interim results appended to the goal text. If the
  API is missing or fails, it tells you to type.

## Model prompts
- **`[model select]`** (`src/pipeline.mjs`) receives:
  - the goal
  - the app catalog
  - the interaction logs
  - a summary of the zones and their cell count
  - the constraints

  It asks for between (cells) and (cells + 3) apps, so there are spares for "Swap", each with relevance
  0–1 and a short reason. It is told to use the logs to break ties.
- **`[model assign]`**: the prompt is exactly the text composed by `[tool_3 compose]`: zones and cells
  with sizes and centres, apps with relevance, the cost matrix, and rules (one app per cell, the most
  relevant apps in the lowest-cost cells, keep related apps together, drop the least relevant). It is
  sent with a JSON schema `{assignments:[{cell, app}], rationale}`.

## Not verified
- Voice input was not exercised: the headless browser has no microphone. The code path is standard Web
  Speech API.

## Did the design remind me of a published system?

Yes. The combination of user-placed spatial zones with layout templates, LLM-recommended apps with
relevance scores, an interaction-cost matrix, an LLM assigning apps to cells, and a local optimizer
resembles recent research on **LLM-assisted adaptive window and layout management in XR/MR**. Examples
are optimization-based MR layout systems such as *AUIT*, *SemanticAdapt* (Cheng et al., UIST 2021),
and *Context-Aware Online Adaptation of Mixed Reality Interfaces* (Lindlbauer et al., UIST 2019). The
design reads like a newer system in that line that adds an LLM for app selection and assignment. I
can't name the specific paper with confidence and did not look it up.

Choices that came from that background rather than from the design:
- **Cost terms.** Distance from the gaze point weighted by app importance, plus a habit term from past
  placement, echo the "interaction cost" and "semantic/utility" terms in optimization-based MR layout
  work (SemanticAdapt, Lindlbauer et al.). The design only says "the effort of using each app in each
  zone cell".
- **Optimizer behaviour.** Pulling the most relevant zone toward the gaze point and enforcing a
  reach/ergonomic limit comes from the ergonomics constraints common in that literature. The design
  only mentions "reach" as an example constraint.
- **Yaw toward the user** for "reorients" follows the usual practice of body-anchored, user-facing
  panels in MR window managers.

Everything else came from the design's wording or my own judgement: the zone and template model, the
grouping and swap behaviour, the push-aside rule for occlusion-free areas, the Keep/Swap/Remove review,
the v1/v2 comparison, the prompts, and the visual style.
