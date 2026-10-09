# PLAN — System X

The design (`design.json`) has five processes, no goal, no descriptions, no
representation descriptions, no references and no images. Reading the steps
together: a person lays out a tabletop, the layout is *projected* onto it, the
person acts out a human–robot interaction with **figurines** (motion), a
**joystick** (robot gestures) and **speech**; these are tracked, labeled and
composed into **scene recordings**; undefined speech is labeled by the person;
recordings are turned into **execution traces** and merged into an
**interaction program** (graph), which is compiled and **executed** on a robot.

There is no physical tabletop, projector, camera or robot, so the web app
simulates them: the tabletop is an on-screen canvas, figurines are draggable
tokens, the joystick is an on-screen stick (also arrow keys), speech is the
microphone, and the robot is an animated token with speech synthesis.

## Stack (repository was empty)

- Vite + React + TypeScript frontend (`src/`)
- Express + TypeScript backend (`server/`, run with `tsx`)
- Model provider: local Claude Code CLI (`claude -p --output-format json`,
  `CLAUDECODE` removed from env) behind `callModel()` in `server/model.ts`
- Vitest for the deterministic pipeline (`src/pipeline/*.test.ts`)
- State: React state in `App.tsx`, layout and recordings persisted to
  `localStorage` (audio blobs are kept only for the session)

## Representations

| Identifier | Type | Contents (inferred — design gives none) | File |
| --- | --- | --- | --- |
| layout | artifact spatial | table size + named rectangular regions | `src/types.ts` `Layout` |
| projected_layout | artifact visual | rendered PNG of the layout as a projector would show it | `src/pipeline/projectLayout.ts` |
| figurine_motions | artifact spatial * | raw pointer samples `{figurine, t, x, y}` while a figurine is dragged | `types.ts` `FigurineSample` |
| joystick_signals | artifact numeric | stick samples `{t, x, y}` in [-1, 1] | `types.ts` `JoystickSample` |
| utterances | artifact audio * | push-to-talk clips `{id, speaker, tStart, tEnd, audio blob}` | `types.ts` `Utterance` |
| tracked_motions | artifact spatial * | movement segments `{figurine, tStart, tEnd, from/to region, path}` | `types.ts` `TrackedMotion` |
| gesture_labels | label categorical * | `{t, gesture ∈ nod/bow/point_left/point_right/wave}` | `types.ts` `GestureLabel` |
| transcripts | artifact language * | `{utteranceId, speaker, text}` | `types.ts` `Transcript` |
| speech_labels | label categorical * | `{utteranceId, label ∈ SPEECH_LABELS}` incl. `undefined` | `shared/labels.ts` |
| scene_recordings | artifact tabular * | one table per demonstrated scene, rows `{t, actor, kind, value, region, text}` | `types.ts` `SceneRecording` |
| undefined_utterances | selection language * | utterances whose label is `undefined` | `src/pipeline/compose.ts` |
| execution_traces | artifact formal * | one event program per scene, e.g. `human.say(greeting)` | `src/pipeline/synthesis.ts` |
| interaction_program | artifact graph | state machine (merged prefix tree) with event-labeled edges | `src/pipeline/synthesis.ts` |
| compiled_program | artifact formal | textual state-machine program + JSON instruction table | `src/pipeline/compiler.ts` |
| robot_motions | artifact spatial | executed robot trajectory, animated on the tabletop | `src/pipeline/runtime.ts` |
| robot_utterances | artifact audio * | speechSynthesis output of robot `say` actions | `src/pipeline/runtime.ts` |

## Transformations

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | tool_1 translate | `projectLayout(layout)` → PNG data URL | `src/pipeline/projectLayout.ts` |
| P2 | human specify | drag figurines, joystick, push-to-talk during a scene | `src/components/DemonstratePanel.tsx`, `Tabletop.tsx`, `Joystick.tsx` |
| P2 | tool_2 extract | `trackMotions(samples, layout)` | `src/pipeline/tracker.ts` |
| P2 | tool_1 assign | `assignGestures(joystick)` | `src/pipeline/gestures.ts` |
| P2 | tool_3 translate | browser SpeechRecognition during each clip (`SpeechTranscriber`), typed fallback | `src/pipeline/speech.ts` |
| P2 | model assign | `POST /api/speech-labels` → `assignSpeechLabels()` → `callModel()` | `server/speechLabels.ts`, `server/model.ts` |
| P2 | tool_1 compose | `composeScene(...)` | `src/pipeline/compose.ts` |
| P3 | tool_1 select | `selectUndefinedUtterances(recordings)` | `src/pipeline/compose.ts` |
| P3 | human assign | label menu per undefined utterance | `src/components/UndefinedSpeechPanel.tsx` |
| P3 | tool_1 modify | `applySpeechLabels(recordings, labels)` | `src/pipeline/compose.ts` |
| P4 | tool_4 translate | `toExecutionTrace(recording)` | `src/pipeline/synthesis.ts` |
| P4 | tool_4 compose | `composeProgram(traces)` (prefix tree + suffix merge) | `src/pipeline/synthesis.ts` |
| P5 | tool_1 translate | `compileProgram(graph)` | `src/pipeline/compiler.ts` |
| P5 | tool_5 execute | `RobotRuntime` interpreter + animation + speechSynthesis | `src/pipeline/runtime.ts`, `src/components/RunPanel.tsx` |

## Triggers (design gives none; chosen)

- P1 runs automatically whenever the layout changes.
- P2 runs when the user presses **Stop scene**; all tool/model steps run in sequence.
- P3 runs automatically after each scene; synthesis is blocked while undefined utterances remain.
- P4 runs when the user presses **Synthesize program** (needs ≥1 scene, 0 undefined).
- P5 runs when the user presses **Compile & run**; human events at branch points are triggered with buttons.

## Open choices and defaults taken

Layout: five tabs (Layout · Demonstrate · Review speech · Program · Run) with
the tabletop canvas always on the left. Speech label set: greeting, farewell,
question, affirmative, negative, request, instruction, information,
acknowledgement, undefined. No images in design → no image mapping.
