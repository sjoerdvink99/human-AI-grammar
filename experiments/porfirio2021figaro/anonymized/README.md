# Audio Tour Studio

![Screenshot of the rebuilt app](screenshot.webp)

An authoring tool for location-triggered audio tours, built from the Human-AI grammar design in
`design.json` ("System X"). You place audio clips on a floor plan. The system works out each clip's
trigger zone, its room, and its transcript, and a model labels what kind of content each clip has.
You review those labels. The tour is then compiled into rules, a graph and a walking script, and you
can simulate it with spatialised audio.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # unit tests for the deterministic tools and the model-output validation
npm run typecheck
npm run build
```

Requirements:
- Node 20+
- The Claude Code CLI on `PATH`. The one model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `CLAUDE_BIN` to use another path.
- Optional: `WHISPER_CMD`, any command that prints a transcript when given an audio file path. Without it, transcripts come from the browser's speech recogniser while you record (best in Chrome), or from the script text of clips made with text-to-speech (macOS `say`).

Project state is saved in `data/project.json` and audio files in `data/audio/`.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(r1) -> [tool_1 translate] -> r1 + (r2)` | `renderPlanSvg` in `shared/tools/tool1_core.ts`; `POST /api/p1/translate`; UI `src/components/Process1Plan.tsx` |
| 2 | `[human specify] -> (r3)* + (r4) + (r5)*` | click the plan, radius slider, record/upload/TTS: `src/components/Process2Author.tsx`, `Recorder.tsx`; `POST /api/p2/specify`, `/api/p2/clip`, `/api/p2/clip-tts` |
| 2 | `[tool_2 extract] -> (r6)*` | `extractZones` in `shared/tools/tool2_extract.ts`; `POST /api/p2/extract` |
| 2 | `[tool_1 assign] -> (r7)*` | `assignRooms` in `tool1_core.ts`; `POST /api/p2/assign` |
| 2 | `[tool_3 translate] -> (r8)*` | `transcribe` in `server/tool3_transcribe.ts`; `POST /api/p2/transcribe` |
| 2 | `[model assign] -> (r9)*` | `classifyTranscripts` / `callModel` in `server/model.ts`; `POST /api/p2/classify` |
| 2 | `[tool_1 compose] -> (r10_1)*` | `composeTables` in `tool1_core.ts`; `POST /api/p2/compose` |
| 3 | `[tool_1 select] -> (r11)*` | `selectSpans` in `tool1_core.ts`; `POST /api/p3/select` (runs automatically) |
| 3 | `[human assign] -> (r9_2)*` | category buttons in `src/components/Process3Review.tsx`; `POST /api/p3/assign` |
| 3 | `[tool_1 modify] -> (r10_2)*` | `modifyTables` in `tool1_core.ts`; `POST /api/p3/modify` |
| 4 | `[tool_4 translate] -> (r12)*` | `translateTables` in `shared/tools/tool4_compiler.ts`; `POST /api/p4/translate` |
| 4 | `[tool_4 compose] -> (r13)` | `composeGraph` (parses the r12 rule text) in `tool4_compiler.ts`; `POST /api/p4/compose` |
| 5 | `[tool_1 translate] -> (r14)` | `translateGraph` in `tool1_core.ts`; `POST /api/p5/translate` |
| 5 | `[tool_5 execute] -> (r15) + (r16)*` | `executeProgram` in `src/tool5_runtime.ts` (Web Audio, in the browser); UI `Process5Simulate.tsx` |

Each representation's type is in `shared/types.ts`, named after its identifier. Both versions of r9
and r10 are kept, so the review screen can show what the author changed.
