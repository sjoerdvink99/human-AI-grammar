# System X — author robot interactions by demonstration

![Screenshot of the rebuilt app](screenshot.webp)

A web implementation of the design in [`design.json`](design.json). A designer draws the robot's
environment, acts out human–robot scenes with two figurines on a (simulated) tabletop, reviews speech the
intent classifier could not handle, synthesizes a state-machine interaction program from the scenes, and
runs it on a simulated mobile robot.

The physical parts of the design (tablet, projector, camera, figurines with joystick controllers, robot)
are simulated in the browser. See [`NOTES.md`](NOTES.md) for every decision the design left open.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in — it is the intent classifier.
`MODEL` (default `haiku`) chooses the model. Voice input uses the browser's Web Speech API
(Chrome, Edge, Safari); every browser can type lines instead.

Checks: `npm run typecheck`, `npm test` (Vitest), and an end-to-end browser walk-through:
`npm run build && DATA_DIR=$(mktemp -d) PORT=3012 npm start` then `CHROME=<chrome binary> npm run smoke`.

## How it works — one tab per process

1. **Environment** – draw and name regions/objects, then project them onto the tabletop.
2. **Demonstrate** – press Record, drag figurines (scroll over one to turn it), use each figurine's
   controller (A tap = wave, A hold = beckon, B = point, stick ↕ = nod, ↔ = shake head), and hold the
   microphone button (or type) to speak as the human or the robot. On Stop the recording is processed.
3. **Resolve speech** – lines the classifier marked `unknown` or with confidence < 0.6 are listed; assign an
   existing category or create a new one.
4. **Synthesize** – scenes become execution traces, then an interaction program (states, transitions, interrupts).
5. **Deploy** – compile for the robot and run it: you play the human, the robot responds.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Draw Environment | `[tool_1 translate]` layout → projected_layout | `projectLayout()` in `src/tools/projection.ts`, triggered from `src/views/EnvironmentView.tsx` |
| 2 Demonstrate Scenes | `[human specify]` figurine_motions, joystick_signals, utterances | `src/components/Tabletop.tsx`, `Joystick.tsx`, `SpeakControls.tsx` (`startUtterance`/`stopUtterance` in `src/tools/speech.ts`) |
| | `[tool_2 extract]` → tracked_motions | `trackFigurines()` / `appendIfMoved()` in `src/tools/vision.ts` (10 Hz colour-marker tracking of canvas frames) |
| | `[tool_1 assign]` → gesture_labels | `recognizeGestures()` in `src/tools/gestures.ts` |
| | `[tool_3 translate]` → transcripts | `transcribe()` in `src/tools/speech.ts` |
| | `[model assign]` → speech_labels | `classifySpeech()` (`src/api.ts`) → `POST /api/classify` → `classifyUtterances()` / `validateLabels()` in `server/classify.ts` → `callModel()` in `server/model.ts` |
| | `[tool_1 compose]` → scene_recordings_1 | `composeScene()` in `src/tools/recording.ts` |
| 3 Resolve Speech Ambiguities | `[tool_1 select]` → undefined_utterances | `selectUndefinedUtterances()` in `src/tools/recording.ts` |
| | `[human assign]` → speech_labels_2 | `src/views/ResolveView.tsx` |
| | `[tool_1 modify]` → scene_recordings_2 | `applySpeechLabels()` in `src/tools/recording.ts` (called from `App.tsx`) |
| 4 Synthesize Interaction Program | `[tool_4 translate]` → execution_traces | `abstractTrace()` / `formatTrace()` in `src/tools/synthesis.ts` |
| | `[tool_4 compose]` → interaction_program | `synthesizeProgram()` in `src/tools/synthesis.ts`, shown by `src/components/ProgramGraph.tsx` |
| 5 Deploy Interaction | `[tool_1 translate]` → compiled_program | `compileProgram()` in `src/tools/compile.ts` |
| | `[tool_5 execute]` → robot_motions + robot_utterances | `RobotRuntime` in `src/tools/robot.ts`, driven by `src/views/DeployView.tsx` (speech output via `speak()`) |

Representation types are in `shared/types.ts`, each named after its design identifier.
The model provider can be swapped by replacing the body of `callModel()` in `server/model.ts`.
