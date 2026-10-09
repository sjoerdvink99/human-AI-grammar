# System X — author robot interactions by acting them out on a tabletop

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, five processes). Lay out a
tabletop, act out scenes with a human and a robot figurine (dragging, a
joystick for robot gestures, and speech), label any speech the model could not
categorize, synthesize an interaction program (state machine) from the scenes,
and run it on a simulated robot.

## Run

```bash
npm install
npm run dev          # Vite on http://localhost:5173, API on :8787
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requires the Claude Code CLI (`claude`) on the PATH and signed in; it is used
for the single model step (speech labeling). Speech recognition uses the
browser's recognizer (Chrome / Edge / Safari); tick *no microphone — type
speech instead* to type utterances.

```bash
npm test            # vitest: pipeline + model-output validation
npm run typecheck
npm run e2e         # headless walkthrough of all five processes (server must run on :8787)
```

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool_1 translate]` layout → projected_layout | `projectLayout()` in `src/pipeline/projectLayout.ts`, run on every layout change in `src/App.tsx`; layout edited in `src/components/LayoutEditor.tsx` |
| 2 | `[human specify]` figurine_motions + joystick_signals + utterances | `src/components/DemonstratePanel.tsx`, `Tabletop.tsx`, `Joystick.tsx` |
| 2 | `[tool_2 extract]` → tracked_motions | `trackMotions()` in `src/pipeline/tracker.ts` |
| 2 | `[tool_1 assign]` → gesture_labels | `assignGestures()` in `src/pipeline/gestures.ts` |
| 2 | `[tool_3 translate]` → transcripts | `SpeechTranscriber` + `transcribeUtterances()` in `src/pipeline/speech.ts` |
| 2 | `[model assign]` → speech_labels | `requestSpeechLabels()` (`src/pipeline/speechLabels.ts`) → `POST /api/speech-labels` → `assignSpeechLabels()` (`server/speechLabels.ts`) → `callModel()` (`server/model.ts`) |
| 2 | `[tool_1 compose]` → scene_recordings | `composeScene()` in `src/pipeline/compose.ts` |
| 3 | `[tool_1 select]` → undefined_utterances | `selectUndefinedUtterances()` in `src/pipeline/compose.ts` |
| 3 | `[human assign]` → speech_labels_2 | `src/components/UndefinedSpeechPanel.tsx` |
| 3 | `[tool_1 modify]` → scene_recordings_2 | `applySpeechLabels()` in `src/pipeline/compose.ts` |
| 4 | `[tool_4 translate]` → execution_traces | `toExecutionTrace()` in `src/pipeline/synthesis.ts` |
| 4 | `[tool_4 compose]` → interaction_program | `composeProgram()` in `src/pipeline/synthesis.ts`; shown by `ProgramGraph.tsx` |
| 5 | `[tool_1 translate]` → compiled_program | `compileProgram()` in `src/pipeline/compiler.ts` |
| 5 | `[tool_5 execute]` → robot_motions + robot_utterances | `RobotRuntime` in `src/pipeline/runtime.ts`, driven by `src/components/RunPanel.tsx` |

Representation types are in `src/types.ts` (named after the design identifiers)
and the speech label set in `shared/labels.ts`. The model provider can be
swapped by replacing `callModel()` in `server/model.ts`.
