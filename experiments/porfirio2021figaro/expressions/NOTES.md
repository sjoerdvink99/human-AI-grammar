# NOTES — decisions the design did not determine

`design.json` gives five process expressions and their connections and nothing
else: no goal, no process descriptions, no representation descriptions, no
references, no images. Everything below was my choice.

## What the system is for (interpretation)

- **Domain.** I read the identifiers (layout, projected layout, figurine motions, joystick, utterances,
  robot motions, robot utterances) as an authoring tool where a person acts out human–robot interactions on
  a tabletop with figurines, and the system synthesizes a robot program from those demonstrations.
- **Physical setup → simulation.** No projector, camera tracker, physical joystick or robot are available, so:
  the table is an SVG canvas whose background *is* the projected image; figurines are draggable tokens; the
  joystick is an on-screen stick (plus arrow keys); speech is the microphone; the robot is an animated
  token that speaks with browser speech synthesis. An "Open projector view" button opens the projected image
  full-window so it could be cast on a real table.
- **Two figurines**, `human` (H) and `robot` (R). The design does not say how many figurines there are.
- **Who the joystick controls.** I made the joystick the robot's gesture input (joystick_signals → gesture_labels).
- **Who speaks.** Speech can belong to either figurine; the user picks with "Speak as human / Speak as robot"
  (push-to-talk toggles). The design does not say how utterances are attributed.

## Representations (contents and formats)

| Identifier | Choice |
| --- | --- |
| layout | table 900×540 units, named rectangular regions (name, colour, x/y/w/h), plus start positions of both figurines. Default layout: entrance, reception, gallery, exit. |
| projected_layout | PNG data URL: black background, faint 50-unit grid, translucent regions with dashed outlines and names, calibration corner marks. |
| figurine_motions | raw pointer samples `{figurine, t, x, y, down}`. |
| joystick_signals | `{t, x, y}` in [-1, 1], sampled every 40 ms while deflected. |
| utterances | push-to-talk clips: MediaRecorder audio blob (object URL, session-only) + time span + speaker. |
| tracked_motions | grab-to-release segments, 3-point smoothing, thinned to ≥4 units/step, from/to region (`floor` outside regions); segments with <12 units displacement dropped. |
| gesture_labels | fixed set: nod (up), bow (down), point_left, point_right, wave (≥2 left/right flips). Deflection threshold 0.5, gap 250 ms splits gestures. |
| transcripts | text from the browser SpeechRecognition captured during each clip, whitespace-normalized, first letter capitalized. |
| speech_labels | fixed speech-act set: greeting, farewell, question, affirmative, negative, request, instruction, information, acknowledgement, undefined. Enforced in code on the server and again on the client; anything outside the set becomes `undefined`. Empty transcripts are `undefined` without calling the model. |
| scene_recordings | one table per scene: rows `{t, actor, kind: move|gesture|say, value, text}`; plus the scene's transcripts, labels and utterances. Shown as a table. |
| undefined_utterances | references (recordingId, utteranceId) to utterances labeled `undefined`. |
| execution_traces | one line per event: `actor.action(arg)`, with the transcript as a `#` comment. Moves that end where the figurine already is are dropped. |
| interaction_program | state machine: prefix tree over all traces, then states with identical futures merged (so branches can re-join). Edges carry support counts and example transcripts. |
| compiled_program | states typed `wait` (robot waits for a human event), `act` (robot acts), `end`; a textual program plus a JSON transition table. Mixed states (robot acted in one scene, waited in another) wait 4 s, then act. Conflicting robot actions → most frequent one, with a warning. |
| robot_motions | animated trajectory of the robot token (recorded path replayed), drawn as a dashed trail. |
| robot_utterances | browser speechSynthesis of the first example transcript for each `robot.say(label)`; listed with replay buttons. |

## Triggers and flow

- Process 1 runs on every layout change (live preview).
- Process 2's tool and model steps run in sequence when the user presses **Stop scene**, with a visible
  step list. If the model call fails: **Retry**, or **Continue — label all speech by hand** (all labels become
  `undefined` and go to process 3).
- Process 3's select runs automatically on every change to the recordings; the user assigns labels with
  buttons and applies them with one button. Synthesis is blocked while any undefined utterance remains.
- Process 4 runs on **Synthesize program**; a "recordings changed" note appears when the program is stale.
- Process 5: **Compile program**, then **Run**. The user plays the human with event buttons (or by dragging H
  into the awaited region).
- Recording several scenes is how branches arise; the design does not say how many scenes are expected.

## Model step

- One model operation, `[model assign]`, via `callModel()` in `server/model.ts`: spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment, prompt on stdin,
  120 s timeout, reads `.result`. JSON is extracted tolerantly (code fences / prose) and validated.
- Prompt: the category list with one-line definitions, the utterances as JSON lines `{id, speaker, text}`
  in spoken order, and an instruction to answer only with `[{"id","label"}]`, using `undefined` when nothing
  fits. Only transcripts and speakers are sent (not motions or gestures, although they are in the preceding state).
- All utterances of a scene are labeled in one batched call.

## Interaction / UI details

- Five tabs: Layout · Demonstrate · Review speech · Program · Run, with counts (scenes, undefined utterances).
- Tabletop on the left, controls panel (400 px) on the right; Program and Review use full-width panels.
- Layout editing: drag to move regions, corner handle to resize, inline name/colour editing, region names
  sanitized and made unique (they become program arguments).
- Speech fallback: a "no microphone — type speech instead" checkbox (and automatic fallback when the mic is
  denied or the browser has no recognizer) shows a text field per clip. This substitutes typed text for the
  audio→text tool step when no audio is available; it is not a separate step in the design.
- Human event buttons show an example transcript; double-firing is prevented while the human token animates.
- Persistence: layout and recordings in `localStorage`; audio only for the session; traces/program/compiled
  program are recomputed on demand.

## Libraries / stack

Vite + React 19 + TypeScript; Express 5 + tsx for the API; Vitest for unit tests; Playwright for a headless
walkthrough (`e2e/walkthrough.mjs`). No UI, graph-layout or highlighting libraries — the node-link view
(longest-path layering, left→right) and the syntax highlighter are hand-written.

## Verification performed

- `npm run typecheck`, `npm run build`, `npm test` (8 tests) pass.
- A real `claude -p` call labeled "Hi there!" → greeting, "Could you tell me where the gallery is?" → question,
  "flibber gonk" → undefined, "" → undefined.
- `npm run e2e` walked all five processes in headless Chromium: two scenes recorded (typed speech), one
  undefined utterance selected and labeled by hand, a 9-state program synthesized with a branch at S3, compiled,
  and executed to the end state with the robot speaking, gesturing and moving. Live microphone + browser speech
  recognition was **not** exercised headlessly; only the typed fallback was.

## Did the design remind me of a published system?

Yes. The combination of a projected tabletop layout, figurines, speech, and synthesis of a robot interaction
program from acted-out scenes strongly reminded me of **Figaro: A Tabletop Authoring Environment for
Human-Robot Interaction** (Porfirio et al., CHI 2021), and more loosely of the same group's earlier work on
synthesizing robot programs from demonstrated interaction traces as transition systems/state machines.
I did not look it up; what follows is from memory and may be inaccurate.

Choices that came from that knowledge rather than from the design:

- The overall reading of the design as an **HRI authoring tool** where a person acts out *both* the human
  and the robot with figurines on a table, and the output is a robot program run on a robot. The design alone
  only names the representations.
- Interpreting `layout` as named **regions** on a tabletop that a projector shows, and moves as region-to-region
  transitions in the program.
- Treating several recorded scenes as **alternative branches** of one interaction and merging them into a
  **state machine** whose branch points are human events and whose transitions are robot actions.
- Labeling speech into **categories** that become program events, and the human resolving utterances that
  could not be categorized before synthesis.
- I do not remember how the original used its joystick, which speech categories it used, how it tracked
  figurines, or how it compiled/executed programs; the gesture set, speech-act set, prefix-tree + suffix-merge
  synthesis, wait/act/timeout compilation, and the simulated robot are my own choices.
