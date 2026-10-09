# PLAN — System X (robot interaction authoring by demonstration)

The design describes a physical tabletop system (tablet, projector, camera, figurines with joystick
controllers, microphone, mobile robot). This build is a **web application that simulates the physical
parts in the browser**, while keeping every transformation of the design as a concrete, separate step.

Stack (empty repo → minimal proposal, taken as default):
- Frontend: Vite + React + TypeScript (`src/`)
- Backend: Express + TypeScript run with `tsx` (`server/`), persists the project to `data/project.json`
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed) behind a
  single function `callModel()` in `server/model.ts`
- Tests: Vitest for the deterministic tools (vision, gestures, recording, synthesis, compile, runtime)

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| layout | `Layout` (spatial) | tabletop size + named regions / objects (rects) | `shared/types.ts`, `src/views/EnvironmentView.tsx` |
| projected_layout | `ProjectedLayout` (visual) | PNG data URL rendered from layout | `src/tools/projection.ts` |
| figurine_motions | `FigurineMotion[]` (spatial)* | raw drag/rotate manipulations of human & robot figurines on the tabletop canvas | `src/components/Tabletop.tsx` |
| joystick_signals | `JoystickSignal[]` (numeric) | timestamped button / stick values per figurine controller | `src/components/Joystick.tsx` |
| utterances | `Utterance[]` (audio)* | push-to-talk audio blobs per speaker (typed fallback) | `src/tools/speech.ts` |
| tracked_motions | `TrackedPose[]` (spatial)* | camera-tracked x, y, θ per figurine per frame | `src/tools/vision.ts` |
| gesture_labels | `GestureLabel[]` (categorical)* | gesture from fixed set (wave, point, nod, shake_head, beckon) | `src/tools/gestures.ts` |
| transcripts | `Transcript[]` (language)* | text of each utterance | `src/tools/speech.ts` |
| speech_labels | `SpeechLabel[]` (categorical)* | intent category ∈ project categories (or `unknown`), confidence, review flag | `server/classify.ts` |
| scene_recordings | `SceneRecording[]` (tabular)* | time-ordered rows: t, actor, event, value, region, near, … | `src/tools/recording.ts` |
| undefined_utterances | `string[]` (selection)* | ids of utterances that are `unknown` or flagged | `src/tools/recording.ts` |
| execution_traces | `ExecutionTrace[]` (formal)* | per scene: steps of trigger + conditions + robot behaviors, shown as DSL | `src/tools/synthesis.ts` |
| interaction_program | `InteractionProgram` (graph) | states, transitions, interrupts | `src/tools/synthesis.ts` |
| compiled_program | `CompiledProgram` (formal) | flat instruction table with resolved coordinates + listing | `src/tools/compile.ts` |
| robot_motions | `RobotMotion[]` (spatial) | robot poses/gestures during execution | `src/tools/robot.ts` |
| robot_utterances | `RobotUtterance[]` (audio)* | speech synthesized by the robot | `src/tools/robot.ts` |

## Transformations (process order)

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | [tool_1 translate] layout → projected_layout | `projectLayout()` | `src/tools/projection.ts` |
| 2 | [human specify] | drag/rotate figurines, joystick panels, push-to-talk | `src/views/DemonstrateView.tsx` |
| 2 | [tool_2 extract] | `trackFigurines()` colour-marker detection on canvas frames | `src/tools/vision.ts` |
| 2 | [tool_1 assign] | `recognizeGestures()` | `src/tools/gestures.ts` |
| 2 | [tool_3 translate] | `transcribe()` Web Speech API (typed fallback) | `src/tools/speech.ts` |
| 2 | [model assign] | `POST /api/classify` → `classifyUtterances()` → `callModel()` | `server/classify.ts`, `server/model.ts` |
| 2 | [tool_1 compose] | `composeScene()` | `src/tools/recording.ts` |
| 3 | [tool_1 select] | `selectUndefinedUtterances()` | `src/tools/recording.ts` |
| 3 | [human assign] | review panel: pick a category or create one | `src/views/ResolveView.tsx` |
| 3 | [tool_1 modify] | `applySpeechLabels()` | `src/tools/recording.ts` |
| 4 | [tool_4 translate] | `abstractTrace()` | `src/tools/synthesis.ts` |
| 4 | [tool_4 compose] | `synthesizeProgram()` | `src/tools/synthesis.ts` |
| 5 | [tool_1 translate] | `compileProgram()` | `src/tools/compile.ts` |
| 5 | [tool_5 execute] | `RobotRuntime` simulated robot (animation + speechSynthesis) | `src/tools/robot.ts`, `src/views/DeployView.tsx` |

## Images
The design has no images.

## Open choices (defaults taken)
- Physical hardware → simulated in browser (tabletop canvas, on-screen joysticks, simulated robot).
- Model: Claude CLI, model `haiku` by default (`MODEL` env var), JSON output validated server-side.
- Speech categories: default set, extensible by the user in process 3.
- Persistence: single JSON project file on the server; audio blobs kept in browser memory only.
- Layout: one page, five numbered tabs matching the five processes.
