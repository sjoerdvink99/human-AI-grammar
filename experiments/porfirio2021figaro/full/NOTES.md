# NOTES — decisions the design did not determine

The design fixes the five processes, their actors, the representations and the order of steps. Everything
below was my choice.

## Platform and libraries
- **Physical hardware → browser simulation.** Tablet, projector, tabletop, camera, figurines, joystick
  controllers and robot are all simulated in one web page. This is the biggest decision: the design
  describes a physical system, but the brief was a runnable web app.
- **Stack:** Vite + React 18 + TypeScript frontend; Express 5 + `tsx` backend; Vitest tests;
  `playwright-core` only for the end-to-end smoke script. No UI component library, no state library
  (one `Project` object in `App.tsx`), no graph library (hand-written SVG).
- **Persistence:** the whole project is one JSON file (`data/project.json`, `DATA_DIR` overrides), autosaved
  600 ms after a change. Recorded audio is kept only as in-memory object URLs (lost on reload); transcripts
  and labels persist.
- **Model provider:** the only model step (`[model assign]`) calls `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment, `--tools ""`, `--no-session-persistence`, a custom
  `--system-prompt`, run in an empty temp directory. Default model `haiku` (fast, classification task), set
  with `MODEL`. All of this sits in `callModel()` in `server/model.ts`.

## Process 1 — Draw Environment
- Layout = a 900 × 560 canvas of axis-aligned rectangles, each a **region** (dashed) or an **object**
  (solid, rounded). Drag on empty space to draw, drag a shape to move it, names edited in a side list.
  Names must be unique and non-empty, because programs refer to regions by name. No polygons, no resizing
  handles, no deleting by keyboard.
- "Projection" (`[tool_1 translate]`) renders the layout to a PNG in a dark, high-contrast projector style.
  The projector palette deliberately avoids the figurine marker colours so the vision step can work.
  Projection is an explicit button; the UI warns when the drawing changed after projecting.
- Nested items: a point belongs to the smallest containing item.

## Process 2 — Demonstrate Scenes
- **Figurines:** a blue "human" disc and an orange "robot" disc, each with a coloured heading dot. Drag to
  move (heading follows the drag direction), scroll over a figurine to turn it.
- **`[tool_2 extract]` computer vision:** real colour-segmentation on the tabletop canvas pixels at 10 Hz
  (sampling every 2nd pixel); position = centroid of body+heading pixels, orientation = direction to the
  heading dot. Poses are stored only when a figurine moved ≥ 3 px or turned ≥ 0.15 rad. Tracking runs live
  during recording (camera frames are not stored); the other steps run when the scene stops.
- **Joystick controllers:** on-screen pad with an analog stick and A/B buttons per figurine.
- **`[tool_1 assign]` gesture set and rules:** `wave` (A tap < 600 ms), `beckon` (A hold), `point` (B),
  `nod` (stick up/down 3 alternations within 1.5 s), `shake_head` (same, left/right).
- **Utterances:** push-to-talk buttons per speaker record audio with `MediaRecorder`; a typed line with a
  speaker selector is the fallback (and how the smoke test works).
- **`[tool_3 translate]`:** the browser Web Speech API (`SpeechRecognition`), started together with the
  recorder for each utterance; 8 s timeout; typed lines pass through unchanged.
- **`[model assign]`:** one batched call per scene. Prompt: system prompt describing the classifier role,
  the category list with descriptions plus `unknown`, utterances as JSON lines with speaker; reply must be
  `{"labels":[{"id","category","confidence","rationale"}]}`. Validation in code: categories outside the
  project set become `unknown`; confidence clamped to 0–1; `needsReview` = `unknown` or confidence < 0.6 or
  empty transcript; unparseable replies flag everything. On a failed call the user can Retry or Skip (all
  lines go to manual review).
- **Default speech categories:** greeting, farewell, thanks, affirm, deny, question, request_help,
  request_guide, request_stop. Robot lines are classified too (for reference), but the robot keeps their
  exact text as its speech.
- **`[tool_1 compose]` table format:** rows `t, actor, event, value, speechLabel, utteranceId, x, y,
  humanRegion, robotRegion, near`. Events: `start` (first frame with both figurines), `enter` (region
  change), `approach` / `leave` (distance < 110 px / > 143 px, hysteresis; actor = the figurine that moved),
  `gesture`, `speech`.
- The processing pipeline is shown as a 5-step checklist naming each design operation.

## Process 3 — Resolve Speech Ambiguities
- Flagged utterances are grouped by scene in a table with transcript, audio playback, the classifier's
  guess, confidence and rationale; a dropdown offers existing categories or "+ new category" (name is
  normalised to snake_case, plus a description that also goes into future classifier prompts).
- "Apply labels to scene" performs `[tool_1 modify]`, bumping the scene `version` (v1 → v2). Earlier label
  versions are not kept (no later step compares them).
- Synthesis is blocked until no flagged utterance remains (the design says synthesis happens after
  ambiguities are resolved).

## Process 4 — Synthesize Interaction Program
- **`[tool_4 translate]` trace format:** each human event (labelled speech, gesture, region entry,
  approach/leave) opens a step; the robot events that follow are its behaviours (`say`, `gesture`,
  `moveTo(region)`, `approach(human)`, `retreat()`). Robot actions before any human event get a `start`
  trigger. Conditions are the human region, robot region and proximity at trigger time. Only the robot's
  final movement per step is kept. Steps without robot behaviour are dropped. Speech left `unknown` is
  ignored as a trigger. Shown in a small text DSL with syntax highlighting.
- **`[tool_4 compose]` algorithm (my own):** (1) a (trigger ⇒ behaviours) pair demonstrated after ≥ 2
  different preceding steps becomes an **interrupt** (applies in any state; `GOTO idle` if it always ended
  the scene, otherwise `RESUME`); (2) build a prefix tree of the remaining steps from `idle`; (3) leaf
  states fold back into `idle` (a finished scene returns the robot to idle); (4) merge states entered by the
  same robot behaviour when their outgoing transitions do not conflict; (5) generalise conditions — a
  trigger with one response in a state gets no conditions, several responses keep only the fields that
  tell them apart; ambiguities are reported as warnings.
- Program view: circular node-link SVG, self-loops drawn as arcs, interrupts in a separate box, and a
  transition table with the number of supporting scenes.

## Process 5 — Deploy Interaction
- **`[tool_1 translate]` compiled format:** per-state rule tables (`match`, `guard`, instruction list,
  `next`) with region names resolved to coordinates, rules sorted most-specific first, plus an
  assembly-like listing (`ON … IF …`, `SAY`, `GESTURE`, `MOVE x,y`, `APPROACH`, `RETREAT`, `GOTO`/`RESUME`).
  Compile fails with a message if a region used by the program no longer exists.
- **`[tool_5 execute]` simulated robot:** moves at 160 px/s, approaches to 70 px from the human, retreats
  to 200 px, gestures last 1.2 s and are shown in a bubble, speech uses `speechSynthesis` (with a timed
  fallback). Interrupts cancel the running behaviour; other events arriving while the robot acts are queued.
  The tester plays the human: drags the blue figurine (region/approach/leave events), uses its controller
  (gestures), and speaks or types (transcribed, then classified by the same model step). Live state is
  highlighted in the program graph; logs list robot utterances and motions.
- "Test" and "deploy" are the same action here (there is no physical robot to deploy to).

## Layout and styling
- One page, header with five numbered tabs (one per process) that turn into green ticks when their output
  exists, plus a badge with the number of flagged utterances. Two-column views: workspace left, outputs right.
- Neutral warm-grey UI, dark "projector" tabletop, blue = human, orange = robot throughout.

## Verification
- `npm run typecheck`, `npm run build` and `npm test` (9 unit tests covering vision, gestures, compose,
  select/modify, synthesis, compile + runtime, and model-output validation) pass.
- `scripts/smoke.mjs` walked through all five processes in headless Chromium against the real Claude CLI:
  layout projected; a scene recorded with typed speech, a robot wave and an approach; both lines classified
  `greeting`; program synthesized and compiled; at run time "good morning!" was classified `greeting` (97%)
  and the robot said its line, waved and approached. Voice input (Web Speech) and the microphone path were
  not exercised in headless mode.

## Did the design remind me of a published system?
Yes. It strongly resembles **Figaro** (Porfirio et al., CHI 2021, "Figaro: A Tabletop Authoring Environment
for Human-Robot Interaction"): a tabletop with a projected environment, human and robot figurines, speech,
and synthesis of a robot interaction program from demonstrated scenes. The same group's earlier work on
synthesising HRI programs from demonstrations / state-machine models also came to mind.

What I took from that knowledge rather than from the design: very little that is concrete, because I do not
remember Figaro's implementation details. The general framing — the demonstrator voices both the human and
the robot in a scene, and the robot's lines become its speech behaviour — fits my memory of Figaro, and I
used it to decide that robot utterances are kept verbatim rather than being turned into intents. I did
**not** copy Figaro's synthesis algorithm (I do not recall it); the prefix-tree / state-merging /
interrupt-extraction approach, the gesture set, the colour-marker vision, the trace DSL, the compiled
instruction format, the speech categories and the whole visual design are my own choices.
