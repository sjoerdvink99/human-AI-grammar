# Implementation notes

Everything below is a decision `design.json` did not determine, with what I chose. The design had no
references and no images.

## Stack and libraries

- **Frontend**: Vite + React 19 + TypeScript. Plain CSS, no UI or charting library; storylines are hand-built SVG.
- **Backend**: Express 5 run with `tsx`. One endpoint, `POST /api/agent/select-action`.
- **Shared code** (`src/shared/`) is used by both: script parser, optimizer, gesture translation, action schema and validation.
- **Tests**: Vitest for the core logic; a Playwright script (`tests/e2e-walkthrough.mts`) walks through all three processes in Chromium.
- **Persistence**: none on the server. Everything lives in browser memory. "Save project" / "Open project" exports and imports one JSON file.

## Model provider and the model step

- The design's model is a *reinforcement-learning actor-critic*. Offline training is out of scope and no API
  key was available, so the `[model select]` step is played by an LLM through the local Claude Code CLI
  (`claude -p --output-format json --json-schema <schema> --tools "" --no-session-persistence --system-prompt …`,
  run with `CLAUDECODE` unset). Everything goes through one function, `callModel()` in `server/llm.ts`.
- The default model is `haiku`, because the loop makes up to 15 calls in a row (about 4–5 s each). `LLM_MODEL` overrides it.
- **One call per action**: each loop iteration is one model call, matching the design's model select → tool execute loop.
  The browser runs the loop so suggestions appear one by one. A Stop button aborts it.
- **What the model sees**: the design's representations are visual, so I turn each layout into text. For every time
  step it gets the top-to-bottom order of character ids with their y values, the scene groups, and the metrics
  (crossings, wiggles, height). It also gets a list of where the designer layout differs from the current one
  (pairs in a different order, y offsets of 20 or more), the actions already applied to the current layout, and the
  script's scenes. The designer layout's own constraints are **not** sent. The agent only sees geometry, like a
  policy that observes layouts.
- **Context per step**: the first call gets `initial_layout` + `user_layout`. Later calls get the latest
  `candidate_layout` + `user_layout`, following the design's states (`initial_layout` drops out after the first action).
- **Prompt**: the system prompt (`server/agent.ts`) explains storylines, the four actions, and the goal: "resemble
  the designer layout while preserving aesthetic quality (few crossings, few wiggles, compact)". It also says to fix
  the largest difference first and not to repeat actions.
- **Output schema / validation**: JSON schema with `type ∈ {order, bend, straighten, space}`, the parameters, and a
  one-sentence `rationale`. `validateAction()` checks that character ids exist, time indices are in range, `t1 ≥ t0`,
  `above ≠ below`, and the gap is within bounds. On an invalid answer, the model is retried once with the error
  message. If it fails again, the loop stops and shows the error.
- **Action space = constraint space**: the agent's "high-level editing actions" use the same four types as the
  designer's layout constraints. Each candidate is `optimize(script, previous candidate's constraints + action)`, so
  the suggestions are cumulative and get closer to the designer's layout step by step.
- **Action limit**: a number input next to the trigger, default 15 as the design says, range 1–40.
- The agent cannot be triggered until the designer has made at least one edit, because there is nothing to resemble otherwise.

## The optimizer (the design's "tool")

- **Data format**: a layout has per-time-step scene groups (ordered top to bottom), a y value per character per
  time step (`null` when the character does not exist), the constraints that produced it, the sketch reshapes applied
  to it, and metrics.
- **Time model**: distinct scene `time` values become time indices 0..T-1. Scenes sharing a time are concurrent.
- **Character lifetime**: a character exists from its first scene to its last. Between scenes it is drawn as its own
  "idle" one-line group, so lines stay continuous.
- **Ordering**: barycentric forward and backward sweeps (6 rounds), keeping the ordering with the fewest crossings.
  `order` constraints are enforced after every sort, by moving the line within its group or by moving whole groups.
- **Positions**: lines in the same scene stay exactly `INNER_GAP` (20) apart. Groups are at least `GROUP_GAP` (60)
  apart, or the gap set by a `space` constraint. Straightening runs 120 Gauss–Seidel passes: each pass pulls every
  group toward its neighbours' y values, toward bend pins (weight 40), toward straighten targets (weight 6), and weakly
  toward a compact stacking (weight 0.04). An exact weighted isotonic regression (pool-adjacent-violators) then
  restores order and minimum gaps.
- **Constraint types and gestures**:
  - **Reorder**: drag a line up or down past other lines. This creates `order` constraints. The time range is the
    horizontal extent of the drag. If the drag is purely vertical, the range extends over the run where both lines
    exist and keep the same in-group / different-group relation.
  - **Bend**: drag a point on a line. This creates `bend {character, t, y}`.
  - **Straighten**: drag horizontally along a line for that span; a click straightens the whole line.
  - **Space**: press in the gap below a group and drag. This creates `space {character above, t-range, gap}`.
- **Conflicts**: a new constraint replaces older ones on the same pair/line and overlapping range (`mergeConstraints`).
  Every constraint is listed with a delete button.
- Gestures can be repeated. The design shows one gesture → constraint → execute pass; I let the designer repeat it
  because the description speaks of "constraint-based interactions" in the plural. The version labels stay as in the
  design (`user_layout_1` before any sketch, `user_layout_2` after).

## Sketch reshape (process 1, select region → sketch path → modify)

- **Region**: a rectangle dragged on the canvas. The selected lines are every character with a point inside it (lines outside are dimmed).
- **Path**: freehand polyline, interpolated by x.
- **Modify**: at each time step inside both the region and the path's x range, the selected lines move as a block
  so that their mean y sits on the path. Their spacing is kept, and unselected lines are left alone, since the
  designer is doing this by hand.
- Clicking "Apply reshape" commits it. Reshapes are stored and re-applied after any later re-optimization, so
  constraint edits made later do not erase them. Each reshape can be removed.
- The agent does not get sketch actions. It only sees the reshaped geometry as part of `user_layout_2`.

## Process 3

- Clicking a suggestion card selects it and opens the Refine & Style stage. Switching to another suggestion asks
  before discarding refinements.
- Refinement uses the same four drag tools. `refined_layout = optimize(script, chosen.constraints + refinement constraints)`.
- **Styling** (`final_storyline`):
  - per-line colour, width, solid/dashed/dotted, hide;
  - line relationships as "twine" (two strands weaving between the lines) or "band" (shaded area between them),
    made by clicking two lines; the time range runs between the two clicks;
  - emoji icons from a palette of 12;
  - uploaded images (stored as data URLs);
  - text annotations with size and colour;
  - a "move marks" tool to drag or delete icons, images and text;
  - background colour and a scene-box toggle.
- **Export**: SVG (serialized DOM) and PNG (SVG drawn on a canvas at 2×).

## Layout, look, interaction

- Three stage tabs: **1 · Shape**, **2 · AI suggestions**, **3 · Refine & style** (enabled once a suggestion is chosen).
- **Shape stage**: tools on the left, the large canvas in the centre, and on the right the initial layout as a
  thumbnail plus the constraint list. This puts `initial_layout` and `user_layout` side by side, as the design's
  states require.
- **Suggest stage**: the original and the designer layouts side by side, and a card gallery underneath. Each card
  shows the action, a thumbnail, metrics, the model's rationale, and a "match %" (the share of character pairs whose
  vertical order agrees with the designer layout). The match % is only a display aid and does not feed into any step.
- **Storyline rendering**: flat segments at each time step joined by cubic Béziers; faint rounded boxes for scenes
  with location labels; character names at each line's start; a 12-colour categorical palette.
- **Script input**: a sample picker, file upload, and a text editor modal. The script can be JSON or a line format
  (`time | location | names`). A character can appear in only one scene per time step; this is checked when the
  script is loaded. Two original sample stories are included.

## Verification

- `npm run typecheck`, `npm run build` and `npm test` (7 tests) pass.
- `tests/e2e-walkthrough.mts` drove the running app through every transformation:
  - reorder, bend and straighten gestures, each creating constraints;
  - region, sketch, apply (`user_layout_2`);
  - the agent loop with real CLI calls (4 actions);
  - choosing a suggestion, a refinement constraint, line style, relationship, icon and text;
  - SVG export.
- No page errors occurred. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?

Yes. It closely matches **PlotThread** (Tang et al., IEEE VIS 2020, "PlotThread: Creating Expressive Storyline
Visualizations using Reinforcement Learning"). In PlotThread, an RL agent trained to imitate designers works
alongside a constraint-based storyline optimizer, which I believe is **iStoryline** (Tang et al., 2018). I did not
look either one up; the following is from memory.

Choices that came from that knowledge rather than from the design:
- **Action space = optimizer constraints**: the agent's actions are the same constraint types the designer uses
  (reordering, bending, straightening, spacing). I recall PlotThread's agent acting through iStoryline-style
  interaction primitives. The design only says "high-level editing actions".
- **The particular constraint set**: shifting/reordering lines, bending, straightening, and adjusting white space.
  My memory of iStoryline's interactions shaped this list; the design only mentions "dragging or bending".
- **The two-stage optimizer**: ordering to reduce crossings, then alignment/compaction to reduce wiggles and white
  space. This is the standard storyline pipeline from that line of work (and from earlier storyline papers).
- **Region + sketched path**: I treated this as moving a bundle of lines to follow a drawn path, which is how I
  remember iStoryline's sketch-based reshaping.
- **Styling options**: line relationships drawn as intertwined ("twine") lines or bands, plus icons, images and text
  annotations, echo what I remember of iStoryline/PlotThread's expressive features. The design lists the categories
  but not their forms.
- **Collecting every intermediate state**: every intermediate layout of one agent rollout becomes a suggestion. The
  design says this too ("progressively modified layouts, which are collected"), so this is design-driven, and it is
  consistent with what I remember.

What I did not take from PlotThread: the actor-critic network itself, any trained policy, and its reward. The LLM
stand-in and its text serialization of layouts are my own substitution, required by the experiment's
no-API-key / CLI-only constraint.
